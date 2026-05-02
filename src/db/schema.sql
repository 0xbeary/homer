-- world_rooms must exist before players/creatures (FK target)
CREATE TABLE IF NOT EXISTS world_rooms (
  id    TEXT PRIMARY KEY,
  name  TEXT NOT NULL,
  exits JSONB NOT NULL DEFAULT '{}'
  -- exits shape: { "north": "corridor", "east": "boss-chamber" }
);

CREATE TABLE IF NOT EXISTS players (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  class            TEXT NOT NULL,
  hp               INT  NOT NULL CHECK (hp >= 0),
  max_hp           INT  NOT NULL CHECK (max_hp > 0),
  stats            JSONB NOT NULL DEFAULT '{}',
  inventory        JSONB NOT NULL DEFAULT '[]',
  location_room_id TEXT NOT NULL REFERENCES world_rooms(id),
  xp               INT  NOT NULL DEFAULT 0 CHECK (xp >= 0),
  CONSTRAINT hp_lte_max CHECK (hp <= max_hp)
);

CREATE TABLE IF NOT EXISTS creatures (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  hp          INT  NOT NULL CHECK (hp >= 0),
  max_hp      INT  NOT NULL CHECK (max_hp > 0),
  ac          INT  NOT NULL,
  damage_dice TEXT NOT NULL,
  room_id     TEXT NOT NULL REFERENCES world_rooms(id),
  -- alive is derived — cannot be set manually
  alive       BOOLEAN GENERATED ALWAYS AS (hp > 0) STORED,
  loot        JSONB NOT NULL DEFAULT '[]',
  CONSTRAINT creature_hp_lte_max CHECK (hp <= max_hp)
);

-- Trigger: reject moves to non-adjacent rooms
CREATE OR REPLACE FUNCTION enforce_valid_move()
RETURNS TRIGGER AS $$
DECLARE
  exits_values TEXT[];
BEGIN
  -- No-op if location unchanged
  IF NEW.location_room_id = OLD.location_room_id THEN
    RETURN NEW;
  END IF;

  -- Collect all destination values from the exits JSONB object
  SELECT ARRAY(SELECT jsonb_array_elements_text(jsonb_path_query_array(exits, '$.* ? (@ != null)')))
    INTO exits_values
    FROM world_rooms
   WHERE id = OLD.location_room_id;

  IF NOT (NEW.location_room_id = ANY(exits_values)) THEN
    RAISE EXCEPTION 'Room "%" is not adjacent to "%"', NEW.location_room_id, OLD.location_room_id;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS check_valid_move ON players;
CREATE TRIGGER check_valid_move
  BEFORE UPDATE OF location_room_id ON players
  FOR EACH ROW EXECUTE FUNCTION enforce_valid_move();
