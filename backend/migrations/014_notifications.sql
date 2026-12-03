BEGIN;

-- In-app notification centre. Rows are created by triggers in the same
-- transaction as the event, so no code path can forget to notify:
--   * a new message                      -> the other person in the conversation
--   * an offer / counter / accept / decline / withdraw -> the other party
--   * an offer expiring                  -> buyer and seller
--   * a price drop on a watched listing  -> everyone watching it (not the owner)
-- Unread notifications about the same thing (one conversation, one offer, one
-- listing) are merged via dedupe_key instead of piling up. Message text is never
-- copied into a notification.
CREATE TABLE notifications (
    id BIGSERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,
    kind VARCHAR(30) NOT NULL CHECK (kind IN (
        'message', 'offer', 'counter', 'accepted', 'declined', 'withdrawn', 'expired', 'price_drop'
    )),
    title VARCHAR(160) NOT NULL,
    body VARCHAR(300) NOT NULL DEFAULT '',
    link VARCHAR(200) NOT NULL CHECK (left(link, 1) = '/' AND left(link, 2) <> '//'),
    dedupe_key VARCHAR(80),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    read_at TIMESTAMPTZ
);

CREATE INDEX idx_notifications_user_recent
    ON notifications(user_id, created_at DESC);

CREATE UNIQUE INDEX idx_notifications_unread_dedupe
    ON notifications(user_id, dedupe_key)
    WHERE read_at IS NULL AND dedupe_key IS NOT NULL;

CREATE OR REPLACE FUNCTION revv_notify(
    p_user INTEGER, p_kind TEXT, p_title TEXT, p_body TEXT, p_link TEXT, p_dedupe TEXT
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO notifications (user_id, kind, title, body, link, dedupe_key)
    VALUES (p_user, p_kind, left(p_title, 160), left(coalesce(p_body, ''), 300), p_link, p_dedupe)
    ON CONFLICT (user_id, dedupe_key) WHERE read_at IS NULL AND dedupe_key IS NOT NULL
    DO UPDATE SET kind = EXCLUDED.kind, title = EXCLUDED.title, body = EXCLUDED.body,
                  link = EXCLUDED.link, created_at = NOW();
END
$$;

-- "2021 Ford Ranger", without the demo suffix.
CREATE OR REPLACE FUNCTION revv_car_name(p_vehicle INTEGER) RETURNS TEXT
LANGUAGE sql STABLE AS $$
    SELECT v.year || ' ' || v.make || ' '
           || trim(regexp_replace(v.model, '\s*[-–—]?\s*DEMO\s*[-–—]?\s*NOT\s+FOR\s+SALE\s*', '', 'i'))
    FROM vehicles v WHERE v.id = p_vehicle
$$;

CREATE OR REPLACE FUNCTION revv_money(p_amount INTEGER) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$ SELECT '$' || to_char(p_amount, 'FM999,999,999') $$;

-- Messages ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION revv_notify_message() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE c RECORD; recipient INTEGER; sender TEXT;
BEGIN
    SELECT * INTO c FROM conversations WHERE id = NEW.conversation_id;
    recipient := CASE WHEN NEW.sender_id = c.buyer_id THEN c.seller_id ELSE c.buyer_id END;
    SELECT full_name INTO sender FROM users WHERE id = NEW.sender_id;
    PERFORM revv_notify(
        recipient, 'message', 'New message from ' || coalesce(sender, 'a REVV user'),
        'About the ' || coalesce(revv_car_name(c.vehicle_id), 'vehicle'),
        '/messages?conversation=' || c.id, 'message:' || c.id
    );
    RETURN NEW;
END
$$;

CREATE TRIGGER messages_notify
    AFTER INSERT ON messages
    FOR EACH ROW EXECUTE FUNCTION revv_notify_message();

-- Offer events -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION revv_notify_offer_event() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE o RECORD; recipient INTEGER; actor TEXT; car TEXT; kind TEXT; title TEXT;
BEGIN
    SELECT * INTO o FROM vehicle_offers WHERE id = NEW.offer_id;
    recipient := CASE WHEN NEW.actor_id = o.buyer_id THEN o.seller_id ELSE o.buyer_id END;
    SELECT full_name INTO actor FROM users WHERE id = NEW.actor_id;
    actor := coalesce(actor, 'The other party');
    car := coalesce(revv_car_name(o.vehicle_id), 'your vehicle');
    kind := CASE NEW.action WHEN 'accept' THEN 'accepted' WHEN 'decline' THEN 'declined'
                            WHEN 'withdraw' THEN 'withdrawn' ELSE NEW.action END;
    title := CASE NEW.action
        WHEN 'offer'    THEN 'New offer of ' || revv_money(NEW.amount_nzd) || ' from ' || actor
        WHEN 'counter'  THEN actor || ' countered with ' || revv_money(NEW.amount_nzd)
        WHEN 'accept'   THEN actor || ' accepted ' || revv_money(NEW.amount_nzd) || ' in principle'
        WHEN 'decline'  THEN actor || ' declined the offer'
        WHEN 'withdraw' THEN actor || ' withdrew their offer'
    END;
    PERFORM revv_notify(recipient, kind, title, 'For the ' || car,
                        '/offers?offer=' || o.id, 'offer:' || o.id);
    RETURN NEW;
END
$$;

CREATE TRIGGER vehicle_offer_events_notify
    AFTER INSERT ON vehicle_offer_events
    FOR EACH ROW EXECUTE FUNCTION revv_notify_offer_event();

-- Offer expiry -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION revv_notify_offer_expired() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE car TEXT;
BEGIN
    car := coalesce(revv_car_name(NEW.vehicle_id), 'the vehicle');
    PERFORM revv_notify(NEW.buyer_id, 'expired', 'Your offer of ' || revv_money(NEW.current_amount_nzd) || ' expired',
                        'For the ' || car || '. You can make a new offer.', '/offers?offer=' || NEW.id, 'offer:' || NEW.id);
    PERFORM revv_notify(NEW.seller_id, 'expired', 'An offer of ' || revv_money(NEW.current_amount_nzd) || ' expired',
                        'For the ' || car || '. Nobody responded in time.', '/offers?offer=' || NEW.id, 'offer:' || NEW.id);
    RETURN NEW;
END
$$;

CREATE TRIGGER vehicle_offers_notify_expired
    AFTER UPDATE OF status ON vehicle_offers
    FOR EACH ROW
    WHEN (NEW.status = 'expired' AND OLD.status IS DISTINCT FROM 'expired')
    EXECUTE FUNCTION revv_notify_offer_expired();

-- Watchlist price drops ---------------------------------------------------------
CREATE OR REPLACE FUNCTION revv_notify_price_drop() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE watcher RECORD; car TEXT; owner INTEGER; status TEXT;
BEGIN
    SELECT owner_id, listing_status INTO owner, status FROM vehicles WHERE id = NEW.vehicle_id;
    IF status <> 'active' THEN RETURN NEW; END IF;
    car := coalesce(revv_car_name(NEW.vehicle_id), 'A car you watch');
    FOR watcher IN SELECT user_id FROM vehicle_watchlists WHERE vehicle_id = NEW.vehicle_id LOOP
        IF owner IS NULL OR watcher.user_id <> owner THEN
            PERFORM revv_notify(watcher.user_id, 'price_drop',
                'Price drop: ' || car || ' is now ' || revv_money(NEW.new_price_nzd),
                'Was ' || revv_money(NEW.old_price_nzd) || '.', '/cars/' || NEW.vehicle_id,
                'price:' || NEW.vehicle_id);
        END IF;
    END LOOP;
    RETURN NEW;
END
$$;

CREATE TRIGGER vehicle_price_changes_notify
    AFTER INSERT ON vehicle_price_changes
    FOR EACH ROW
    WHEN (NEW.new_price_nzd < NEW.old_price_nzd)
    EXECUTE FUNCTION revv_notify_price_drop();

COMMIT;
