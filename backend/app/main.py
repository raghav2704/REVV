
import io
import os
import logging
import re
import uuid
from pathlib import Path
from typing import Annotated
from app.routes.vehicle_catalogue import router as vehicle_catalogue_router
from app.routes.messaging import router as messaging_router
from app.routes.deals import router as deals_router
from app.routes.recommendations import router as recommendations_router
from app.routes.reports import router as reports_router
from app.routes.saved_searches import router as saved_searches_router
from app.routes.advisor import router as advisor_router
from app.routes.password_reset import router as password_reset_router
from app.routes.account import router as account_router
from app.routes.seller_tools import router as seller_tools_router
from app.routes.notifications import router as notifications_router
from app.routes.dealers import router as dealers_router
from app.routes.buyer_ai import router as buyer_ai_router
from app.routes.dealer_accounts import public_dealer, router as dealer_accounts_router
from app.routes.valuation import router as valuation_router
from app.vehicle_spec_schemas import PUBLISH_REQUIRED, VehicleCreate, VehicleUpdate, require_key_specs
from app.routes.dealer import router as dealer_router

from fastapi import (
    Depends,
    FastAPI,
    File,
    HTTPException,
    Request,
    UploadFile,
    status,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.utils import get_openapi
from fastapi.responses import FileResponse, JSONResponse
from fastapi.exceptions import RequestValidationError
from starlette.middleware.trustedhost import TrustedHostMiddleware
from app.security import ALLOWED_ORIGINS, ALLOWED_HOSTS, PRODUCTION, SecurityMiddleware, verify_write_origin

from PIL import Image, ImageOps, UnidentifiedImageError
# Register only supported decoders. Broad Image.init() loads unused native
# codecs, and a malformed upload must not trigger those optional modules.
from PIL import JpegImagePlugin as _jpeg_plugin, PngImagePlugin as _png_plugin, WebPImagePlugin as _webp_plugin
from pydantic import BaseModel, Field
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import Vehicle, VehicleImage
from app.models.user import User
from app.routes.auth import (
    get_current_user,
    get_optional_current_user,
    router as auth_router,
)


logger = logging.getLogger(__name__)

# --------------------------------------------------
# APPLICATION
# --------------------------------------------------

app = FastAPI(
    title="REVV API",
    description="New Zealand Automotive Marketplace API",
    version="1.0.0",
    docs_url=None if PRODUCTION else "/docs",
    redoc_url=None if PRODUCTION else "/redoc",
    openapi_url=None if PRODUCTION else "/openapi.json",
)

app.include_router(auth_router)
app.include_router(vehicle_catalogue_router)
app.include_router(messaging_router)
app.include_router(deals_router)
app.include_router(recommendations_router)
app.include_router(reports_router)
app.include_router(saved_searches_router)
app.include_router(advisor_router)
app.include_router(password_reset_router)
app.include_router(account_router)
app.include_router(seller_tools_router)
app.include_router(notifications_router)
app.include_router(dealers_router)
app.include_router(buyer_ai_router)
app.include_router(dealer_accounts_router)
app.include_router(valuation_router)
app.include_router(dealer_router)




# --------------------------------------------------
# CORS
# --------------------------------------------------

FRONTEND_ORIGINS = ALLOWED_ORIGINS
ALLOWED_WRITE_ORIGINS = ALLOWED_ORIGINS
app.add_middleware(SecurityMiddleware)
if PRODUCTION:
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=ALLOWED_HOSTS)
# CORS stays outermost so browser clients can read permitted error responses.
app.add_middleware(
    CORSMiddleware, allow_origins=sorted(FRONTEND_ORIGINS),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
    allow_headers=["Content-Type"],
)


@app.exception_handler(RequestValidationError)
async def safe_validation_error(request, error):
    # Pydantic's default response includes raw input, including passwords.
    errors = [{"loc": item["loc"], "msg": item["msg"], "type": item["type"]} for item in error.errors()]
    return JSONResponse(status_code=422, content={"detail": errors})


@app.exception_handler(Exception)
async def safe_internal_error(request, error):
    # Never log exception text/SQL parameters, cookies or request bodies.
    logging.getLogger("revv.security").error("event=internal_error type=%s", type(error).__name__)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})

# --------------------------------------------------
# FILE STORAGE
# --------------------------------------------------

BACKEND_DIR = Path(__file__).resolve().parent.parent
# REVV_UPLOAD_DIR points uploads at a persistent disk in production.
UPLOAD_DIR = Path(os.getenv("REVV_UPLOAD_DIR", str(BACKEND_DIR / "uploads" / "vehicles")))

UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


MAX_IMAGES_PER_VEHICLE = 10
MAX_UPLOAD_BYTES = 5 * 1024 * 1024
MAX_IMAGE_PIXELS = 25_000_000

# --------------------------------------------------
# DATABASE
# --------------------------------------------------

def get_db():
    db = SessionLocal()

    try:
        yield db
    finally:
        db.close()



# Uploaded photos are served through an authorized route, not StaticFiles.
# This checks publication status on every request, including bookmarked URLs.
def can_view_vehicle_photos(car: Vehicle, user: User | None) -> bool:
    if car.listing_status == "active":
        return True
    return user is not None and (
        user.role == "admin" or car.owner_id == user.id
    )


@app.get("/uploads/vehicles/{filename}")
def serve_vehicle_photo(
    filename: str,
    db: Session = Depends(get_db),
    user: User | None = Depends(get_optional_current_user),
):
    # REVV generates filenames with uuid.uuid4().hex + '.jpg'.
    if not re.fullmatch(r"[0-9a-f]{32}\.jpg", filename):
        raise HTTPException(status_code=404, detail="Photo not found")

    photo = db.scalar(
        select(VehicleImage).where(VehicleImage.filename == filename)
    )
    if photo is None:
        raise HTTPException(status_code=404, detail="Photo not found")

    car = db.get(Vehicle, photo.vehicle_id)
    if car is None or not can_view_vehicle_photos(car, user):
        raise HTTPException(status_code=404, detail="Photo not found")

    path = UPLOAD_DIR / filename
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Photo not found")

    return FileResponse(
        path,
        media_type="image/jpeg",
        headers={"Cache-Control": "private, no-store"},
    )


# --------------------------------------------------
# PHOTO MANAGEMENT - OWNER OR ADMIN
# --------------------------------------------------

class PhotoOrderRequest(BaseModel):
    image_ids: list[int] = Field(
        min_length=1,
        max_length=10,
    )


def get_owned_photo(
    car_id: int,
    image_id: int,
    db: Session,
) -> VehicleImage:
    image = db.scalar(
        select(VehicleImage).where(
            VehicleImage.id == image_id,
            VehicleImage.vehicle_id == car_id,
        )
    )

    if image is None:
        raise HTTPException(
            status_code=404,
            detail="Vehicle photo not found",
        )

    return image


# --------------------------------------------------
# DELETE AN INDIVIDUAL VEHICLE PHOTO
# --------------------------------------------------

@app.delete(
    "/api/v1/cars/{car_id}/images/{image_id}"
)
def delete_vehicle_photo(
    car_id: int,
    image_id: int,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    verify_write_origin(request)
    require_listing_access(car_id, db, user)

    image = get_owned_photo(
        car_id,
        image_id,
        db,
    )

    filename = image.filename
    was_cover = image.is_cover

    db.delete(image)
    db.flush()

    remaining = db.scalars(
        select(VehicleImage)
        .where(VehicleImage.vehicle_id == car_id)
        .order_by(
            VehicleImage.position,
            VehicleImage.id,
        )
    ).all()

    for index, photo in enumerate(remaining):
        photo.position = index

        # Guarantee one cover for non-empty galleries.
        if was_cover:
            photo.is_cover = index == 0

    db.commit()

    # Delete the physical photo only after DB success.
    try:
        (UPLOAD_DIR / filename).unlink(
            missing_ok=True
        )
    except OSError:
        logger.exception(
            "Unable to remove photo file: %s",
            filename,
        )

    return {
        "message": "Photo deleted successfully",
        "deleted_image_id": image_id,
        "remaining_images": len(remaining),
    }


# --------------------------------------------------
# SET A NEW COVER PHOTO
# --------------------------------------------------

@app.patch(
    "/api/v1/cars/{car_id}/images/{image_id}/cover"
)
def set_vehicle_cover_photo(
    car_id: int,
    image_id: int,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    verify_write_origin(request)
    require_listing_access(car_id, db, user)

    selected = get_owned_photo(
        car_id,
        image_id,
        db,
    )

    photos = db.scalars(
        select(VehicleImage).where(
            VehicleImage.vehicle_id == car_id
        )
    ).all()

    for photo in photos:
        photo.is_cover = (
            photo.id == selected.id
        )

    db.commit()
    db.refresh(selected)

    return {
        "message": "Cover photo updated",
        "vehicle_id": car_id,
        "cover_image": image_to_dict(selected),
    }


# --------------------------------------------------
# REORDER VEHICLE PHOTOS
# --------------------------------------------------

@app.put(
    "/api/v1/cars/{car_id}/images/order"
)
def reorder_vehicle_photos(
    car_id: int,
    payload: PhotoOrderRequest,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    verify_write_origin(request)
    require_listing_access(car_id, db, user)

    photos = db.scalars(
        select(VehicleImage).where(
            VehicleImage.vehicle_id == car_id
        )
    ).all()

    requested_ids = payload.image_ids
    existing_ids = {photo.id for photo in photos}

    if len(requested_ids) != len(set(requested_ids)):
        raise HTTPException(
            status_code=422,
            detail="Duplicate photo IDs are not allowed",
        )

    if set(requested_ids) != existing_ids:
        raise HTTPException(
            status_code=422,
            detail=(
                "Provide every photo ID belonging "
                "to this vehicle, exactly once"
            ),
        )

    positions = {
        image_id: index
        for index, image_id in enumerate(requested_ids)
    }

    for photo in photos:
        photo.position = positions[photo.id]

    db.commit()

    ordered = sorted(
        photos,
        key=lambda photo: photo.position,
    )

    return {
        "message": "Photo order updated",
        "vehicle_id": car_id,
        "images": [
            image_to_dict(photo)
            for photo in ordered
        ],
    }

# --------------------------------------------------
# V2 request validation imported from app.vehicle_spec_schemas
# --------------------------------------------------

# SECURITY HELPERS
# --------------------------------------------------

def require_listing_access(
    car_id: int,
    db: Session,
    user: User,
) -> Vehicle:
    car = db.get(Vehicle, car_id)

    if car is None:
        raise HTTPException(
            status_code=404,
            detail="Vehicle not found",
        )

    # Admin can manage every vehicle.
    if user.role == "admin":
        return car

    # Dealer staff whose role covers this listing's branch may manage it.
    if car.owner_id != user.id:
        org_id, branch_id = db.execute(
            text("SELECT org_id, branch_id FROM vehicles WHERE id = :id"), {"id": car.id}
        ).one()
        if org_id is not None:
            from app.dealers.permissions import membership
            member = membership(db, user.id, org_id)
            if member is not None and member.can("inventory.manage", branch_id) and member.reaches_branch(branch_id):
                return car

    # Unassigned demo cars are admin-only.
    if car.owner_id != user.id:
        raise HTTPException(
            status_code=403,
            detail=(
                "You do not have permission "
                "to manage this listing"
            ),
        )

    return car


def require_admin(user: User):
    if user.role != "admin":
        raise HTTPException(
            status_code=403,
            detail="Administrator access required",
        )


# --------------------------------------------------
# SERIALISERS
# --------------------------------------------------


def vehicle_to_dict(car: Vehicle):
    """
    Public-facing vehicle information.

    Registration plates, VINs and ownership identifiers
    are deliberately excluded from public responses.
    """

    return {
        # Basic listing information
        "id": car.id,
        "make": car.make,
        "model": car.model,
        "year": car.year,
        "price_nzd": car.price_nzd,
        "mileage_km": car.mileage_km,
        "location": car.location,

        # Vehicle identity
        "variant": car.variant,

        # Body and appearance
        "body_type": car.body_type,
        "exterior_colour": car.exterior_colour,
        "seats": car.seats,

        # Mechanical specifications
        "fuel_type": car.fuel_type,
        "transmission": car.transmission,
        "drivetrain": car.drivetrain,
        "engine_cc": car.engine_cc,

        # Condition and origin
        "condition": car.condition,
        "vehicle_origin": car.vehicle_origin,

        # Listing content
        "description": car.description,
        "listing_status": car.listing_status,
        "wof_expiry": car.wof_expiry.isoformat() if car.wof_expiry else None,
        "registration_expiry": (
            car.registration_expiry.isoformat()
            if car.registration_expiry else None
        ),
    }



def image_to_dict(image: VehicleImage):
    return {
        "id": image.id,
        "url": (
            f"/uploads/vehicles/{image.filename}"
        ),
        "is_cover": image.is_cover,
        "position": image.position,
    }


# --------------------------------------------------
# HEALTH CHECK
# --------------------------------------------------

@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "REVV API",
    }



# --------------------------------------------------
# PUBLIC VEHICLE LISTINGS
# Only active vehicles appear in Explore Vehicles.
# --------------------------------------------------

@app.get("/api/v1/cars")
def list_cars(
    db: Session = Depends(get_db),
):
    cars = db.scalars(
        select(Vehicle)
        .where(Vehicle.listing_status == "active")
        .order_by(Vehicle.id)
    ).all()

    # One bounded query for every listed car's photos, instead of the client
    # requesting /images once per car. Only active (public) listings are here.
    photos: dict[int, list] = {car.id: [] for car in cars}
    if photos:
        for image in db.scalars(
            select(VehicleImage)
            .where(VehicleImage.vehicle_id.in_(list(photos)))
            .order_by(VehicleImage.vehicle_id, VehicleImage.position, VehicleImage.id)
        ).all():
            photos[image.vehicle_id].append(image_to_dict(image))

    data = [{**vehicle_to_dict(car), "images": photos[car.id]} for car in cars]

    return {
        "data": data,
        "pagination": {
            "page": 1,
            "page_size": len(data),
            "total": len(data),
            "total_pages": 1 if data else 0,
        },
    }


# --------------------------------------------------
# PUBLIC VEHICLE DETAILS
# Draft, sold and withdrawn vehicles are not public.
# --------------------------------------------------

@app.get("/api/v1/cars/{car_id}")
def get_car(
    car_id: int,
    db: Session = Depends(get_db),
):
    car = db.get(Vehicle, car_id)

    if car is None or car.listing_status != "active":
        raise HTTPException(
            status_code=404,
            detail="Vehicle not found",
        )

    return {**vehicle_to_dict(car), "dealer": public_dealer(db, car.owner_id)}



# --------------------------------------------------
# CREATE VEHICLE - LOGIN REQUIRED
# --------------------------------------------------

@app.post(
    "/api/v1/cars",
    status_code=status.HTTP_201_CREATED,
)
def create_car(
    payload: VehicleCreate,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    verify_write_origin(request)

    car = Vehicle(
        **payload.model_dump(),
        owner_id=user.id,
    )

    db.add(car)
    db.commit()
    db.refresh(car)

    return vehicle_to_dict(car)



# --------------------------------------------------
# EDIT VEHICLE - OWNER OR ADMIN
# Supports clearing optional vehicle specifications.
# --------------------------------------------------

@app.patch("/api/v1/cars/{car_id}")
def update_car(
    car_id: int,
    changes: VehicleUpdate,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    verify_write_origin(request)

    # Existing security helper:
    # Owner can edit their own listing.
    # Admin can edit any listing.
    car = require_listing_access(
        car_id,
        db,
        user,
    )

    updates = changes.model_dump(
        exclude_unset=True
    )
    was_active = car.listing_status == "active"

    required_fields = {
        "make",
        "model",
        "year",
        "price_nzd",
        "mileage_km",
        "location",
    }

    nullable_fields = {
        "variant",
        "registration_plate",
        "vin",
        "body_type",
        "exterior_colour",
        "seats",
        "fuel_type",
        "transmission",
        "drivetrain",
        "engine_cc",
        "condition",
        "vehicle_origin",
        "wof_expiry",
        "registration_expiry",
        "description",
    }

    allowed_statuses = {
        "active",
        "draft",
        "sold",
        "withdrawn",
    }

    for field, value in updates.items():
        # Required vehicle fields must remain populated.
        if field in required_fields and value is None:
            raise HTTPException(
                status_code=422,
                detail=f"{field} cannot be null",
            )

        # Optional specifications may be cleared.
        if field in nullable_fields:
            setattr(car, field, value)
            continue

        # Listing status must always be a valid value.
        if field == "listing_status":
            if value not in allowed_statuses:
                raise HTTPException(
                    status_code=422,
                    detail="Invalid listing status",
                )

            setattr(car, field, value)
            continue

        if field in required_fields:
            setattr(car, field, value)
            continue

        raise HTTPException(
            status_code=422,
            detail=f"Updating {field} is not permitted",
        )

    # Publishing (or removing a key spec from a published listing) needs body,
    # fuel and transmission. Other edits to older incomplete listings still work.
    publishing = updates.get("listing_status") == "active" and not was_active
    clearing = any(field in PUBLISH_REQUIRED and value is None for field, value in updates.items())
    if publishing or (clearing and car.listing_status == "active"):
        try:
            require_key_specs(car.listing_status, car)
        except ValueError as error:
            db.rollback()
            raise HTTPException(status_code=422, detail=str(error)) from None

    db.commit()
    db.refresh(car)

    return vehicle_to_dict(car)



# --------------------------------------------------
# VEHICLE IMAGE UPLOAD - OWNER OR ADMIN
# --------------------------------------------------

@app.post(
    "/api/v1/cars/{car_id}/images",
    status_code=status.HTTP_201_CREATED,
)
async def upload_car_images(
    car_id: int,
    files: Annotated[list[UploadFile], File()],
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    verify_write_origin(request)

    require_listing_access(
        car_id,
        db,
        user,
    )

    if not files or len(files) > MAX_IMAGES_PER_VEHICLE:
        raise HTTPException(
            status_code=400,
            detail="Upload between 1 and 10 images",
        )

    existing = db.scalars(
        select(VehicleImage)
        .where(VehicleImage.vehicle_id == car_id)
        .order_by(
            VehicleImage.position,
            VehicleImage.id,
        )
    ).all()

    if (
        len(existing) + len(files)
        > MAX_IMAGES_PER_VEHICLE
    ):
        raise HTTPException(
            status_code=400,
            detail="Maximum 10 photos per vehicle",
        )

    saved_paths: list[Path] = []
    added_images: list[VehicleImage] = []

    try:
        for index, file in enumerate(files):
            raw = await file.read(
                MAX_UPLOAD_BYTES + 1
            )

            if len(raw) > MAX_UPLOAD_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail="Each photo must be 5 MB or less",
                )

            try:
                with Image.open(
                    io.BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]
                ) as source:
                    if source.format not in {
                        "JPEG",
                        "PNG",
                        "WEBP",
                    }:
                        raise HTTPException(
                            status_code=400,
                            detail=(
                                "Only JPG, PNG and WEBP "
                                "photos are supported"
                            ),
                        )

                    width, height = source.size

                    if (
                        width * height
                        > MAX_IMAGE_PIXELS
                    ):
                        raise HTTPException(
                            status_code=400,
                            detail="Image dimensions are too large",
                        )

                    source.verify()

                with Image.open(
                    io.BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]
                ) as source:
                    processed = ImageOps.exif_transpose(
                        source
                    )

                    processed.thumbnail(
                        (1600, 1600)
                    )

                    if processed.mode in {
                        "RGBA",
                        "LA",
                    } or (
                        processed.mode == "P"
                        and "transparency"
                        in processed.info
                    ):
                        rgba = processed.convert("RGBA")

                        background = Image.new(
                            "RGB",
                            rgba.size,
                            (255, 255, 255),
                        )

                        background.paste(
                            rgba,
                            mask=rgba.getchannel("A"),
                        )

                        processed = background
                    else:
                        processed = processed.convert(
                            "RGB"
                        )

                    filename = (
                        f"{uuid.uuid4().hex}.jpg"
                    )

                    destination = (
                        UPLOAD_DIR / filename
                    )

                    processed.save(
                        destination,
                        format="JPEG",
                        quality=85,
                        optimize=True,
                    )

                    saved_paths.append(
                        destination
                    )

            except HTTPException:
                raise

            except (
                UnidentifiedImageError,
                Image.DecompressionBombError,
                OSError,
                ValueError,
            ) as error:
                raise HTTPException(
                    status_code=400,
                    detail="Invalid or damaged image",
                ) from error

            image_record = VehicleImage(
                vehicle_id=car_id,
                filename=filename,
                position=len(existing) + index,
                is_cover=(
                    len(existing) == 0
                    and index == 0
                ),
            )

            db.add(image_record)
            added_images.append(image_record)

        db.commit()

        for image in added_images:
            db.refresh(image)

        return {
            "vehicle_id": car_id,
            "images": [
                image_to_dict(image)
                for image in added_images
            ],
        }

    except Exception:
        db.rollback()

        for path in saved_paths:
            try:
                path.unlink(missing_ok=True)
            except OSError:
                logger.exception(
                    "Unable to clean up uploaded image"
                )

        raise

    finally:
        for file in files:
            await file.close()


# --------------------------------------------------
# PUBLIC VEHICLE PHOTOS
# --------------------------------------------------

@app.get("/api/v1/cars/{car_id}/images")
def get_car_images(
    car_id: int,
    db: Session = Depends(get_db),
    user: User | None = Depends(get_optional_current_user),
):
    car = db.get(Vehicle, car_id)

    if car is None or not can_view_vehicle_photos(car, user):
        raise HTTPException(
            status_code=404,
            detail="Vehicle not found",
        )

    images = db.scalars(
        select(VehicleImage)
        .where(VehicleImage.vehicle_id == car_id)
        .order_by(VehicleImage.position, VehicleImage.id)
    ).all()

    return {
        "vehicle_id": car_id,
        "images": [image_to_dict(image) for image in images],
    }


# --------------------------------------------------
# DELETE VEHICLE - OWNER OR ADMIN
# --------------------------------------------------

@app.delete("/api/v1/cars/{car_id}")
def delete_car(
    car_id: int,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    verify_write_origin(request)

    car = require_listing_access(
        car_id,
        db,
        user,
    )

    images = db.scalars(
        select(VehicleImage).where(
            VehicleImage.vehicle_id == car_id
        )
    ).all()

    filenames = [
        image.filename
        for image in images
    ]

    for image in images:
        db.delete(image)

    db.delete(car)
    db.commit()

    for filename in filenames:
        try:
            (UPLOAD_DIR / filename).unlink(
                missing_ok=True
            )
        except OSError:
            logger.exception(
                "Could not remove vehicle photo: %s",
                filename,
            )

    return {
        "message": "Vehicle deleted successfully",
        "deleted_vehicle_id": car_id,
        "deleted_images": len(images),
    }


# --------------------------------------------------
# MY LISTINGS - LOGIN REQUIRED
# --------------------------------------------------

@app.get("/api/v1/my/cars")
def get_my_listings(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    cars = db.scalars(
        select(Vehicle)
        .where(Vehicle.owner_id == user.id)
        .order_by(Vehicle.id.desc())
    ).all()

    return {
        "data": [
            vehicle_to_dict(car)
            for car in cars
        ],
        "total": len(cars),
    }


# --------------------------------------------------
# ADMIN LISTINGS - ADMIN ONLY
# --------------------------------------------------

@app.get("/api/v1/admin/cars")
def get_admin_listings(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    require_admin(user)

    cars = db.scalars(
        select(Vehicle)
        .order_by(Vehicle.id.desc())
    ).all()

    return {
        "data": [
            vehicle_to_dict(car)
            for car in cars
        ],
        "total": len(cars),
    }


# --------------------------------------------------
# OPENAPI IMAGE UPLOAD COMPATIBILITY
# --------------------------------------------------

def custom_openapi():
    if app.openapi_schema is not None:
        return app.openapi_schema

    schema = get_openapi(
        title=app.title,
        version=app.version,
        description=app.description,
        routes=app.routes,
    )

    for component in (
        schema.get("components", {})
        .get("schemas", {})
        .values()
    ):
        for property_schema in (
            component.get("properties", {})
            .values()
        ):
            items = property_schema.get(
                "items",
                {},
            )

            if (
                items.get("contentMediaType")
                == "application/octet-stream"
            ):
                items.pop(
                    "contentMediaType",
                    None,
                )
                items["format"] = "binary"

    app.openapi_schema = schema

    return schema


app.openapi = custom_openapi
