-- ============================================================================
-- EMQX Cloud Serverless -> Supabase PostgREST RPC Functions
-- Installed idempotently via `pnpm db:init-rpc` (or Supabase SQL Editor).
-- ============================================================================

-- 1. Ingest 2-minute averaged telemetry from `autosprayer/+/telemetry`
CREATE OR REPLACE FUNCTION public.ingest_telemetry(
  p_device_id text,
  p_payload jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_device text := COALESCE(NULLIF(TRIM(p_device_id), ''), 'SPRAYER-01');
  v_temp_valid boolean := COALESCE((p_payload->>'tempValid')::boolean, false);
  v_temp_c real := CASE
    WHEN v_temp_valid AND NULLIF(p_payload->>'tempC', '') IS NOT NULL
      THEN (p_payload->>'tempC')::real
    ELSE NULL
  END;
  v_temp_min real := CASE
    WHEN v_temp_valid AND NULLIF(p_payload->>'tempMinC', '') IS NOT NULL
      THEN (p_payload->>'tempMinC')::real
    ELSE NULL
  END;
  v_temp_max real := CASE
    WHEN v_temp_valid AND NULLIF(p_payload->>'tempMaxC', '') IS NOT NULL
      THEN (p_payload->>'tempMaxC')::real
    ELSE NULL
  END;
  v_samples integer := GREATEST(0, COALESCE(NULLIF(p_payload->>'sampleCount', '')::integer, CASE WHEN v_temp_valid THEN 1 ELSE 0 END));
  v_water_low boolean := COALESCE((p_payload->>'waterLow')::boolean, false);
  v_pump_on boolean := COALESCE((p_payload->>'pumpOn')::boolean, false);
  v_mode text := COALESCE(NULLIF(p_payload->>'mode', ''), 'OFF');
  v_uptime bigint := GREATEST(0, COALESCE(NULLIF(p_payload->>'uptimeSec', '')::bigint, 0));
BEGIN
  INSERT INTO public.telemetry_logs (
    device_id,
    recorded_at,
    temp_c,
    temp_min_c,
    temp_max_c,
    sample_count,
    temp_valid,
    water_low,
    pump_on,
    mode,
    uptime_sec
  ) VALUES (
    v_device,
    NOW(),
    v_temp_c,
    v_temp_min,
    v_temp_max,
    v_samples,
    v_temp_valid,
    v_water_low,
    v_pump_on,
    v_mode,
    v_uptime
  );
END;
$$;

-- 2. Record discrete spray lifecycle events from `autosprayer/+/events`
CREATE OR REPLACE FUNCTION public.record_spray_event(
  p_device_id text,
  p_payload jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_device text := COALESCE(NULLIF(TRIM(p_device_id), ''), 'SPRAYER-01');
  v_type text := COALESCE(NULLIF(p_payload->>'type', ''), '');
  v_mode text := COALESCE(NULLIF(p_payload->>'mode', ''), 'OFF');
  v_temp_c real := CASE
    WHEN NULLIF(p_payload->>'tempC', '') IS NOT NULL
      THEN (p_payload->>'tempC')::real
    ELSE NULL
  END;
  v_duration integer := CASE
    WHEN NULLIF(p_payload->>'durationSec', '') IS NOT NULL
      THEN GREATEST(0, (p_payload->>'durationSec')::integer)
    ELSE NULL
  END;
  v_actor text := NULLIF(TRIM(COALESCE(p_payload->>'actor', '')), '');
  v_trigger text := NULLIF(TRIM(COALESCE(p_payload->>'triggerSource', '')), '');
  v_outcome text;
  v_active_id bigint;
  v_active_start timestamptz;
BEGIN
  IF v_type IN ('AUTO_STARTED', 'MANUAL_STARTED') THEN
    -- Close any lingering active cycle first
    UPDATE public.spray_cycles
    SET
      ended_at = NOW(),
      duration_sec = GREATEST(0, ROUND(EXTRACT(EPOCH FROM (NOW() - started_at)))::integer),
      end_temp_c = COALESCE(v_temp_c, end_temp_c),
      outcome = 'INTERRUPTED'
    WHERE device_id = v_device
      AND outcome = 'ACTIVE';

    IF v_trigger IS NULL THEN
      IF v_type = 'MANUAL_STARTED' THEN
        v_trigger := CASE WHEN v_actor IS NOT NULL THEN 'MANUAL_REMOTE' ELSE 'MANUAL_LOCAL' END;
      ELSE
        v_trigger := CASE WHEN v_mode = 'SCHEDULE' THEN 'AUTO_SCHEDULE' ELSE 'AUTO_INTERVAL' END;
      END IF;
    END IF;

    INSERT INTO public.spray_cycles (
      device_id,
      trigger_source,
      triggered_by_name,
      started_at,
      start_temp_c,
      outcome
    ) VALUES (
      v_device,
      v_trigger,
      v_actor,
      NOW(),
      v_temp_c,
      'ACTIVE'
    );
    RETURN;
  END IF;

  v_outcome := CASE v_type
    WHEN 'AUTO_FINISHED' THEN 'COMPLETED'
    WHEN 'MANUAL_STOPPED' THEN 'STOPPED_MANUAL'
    WHEN 'ABORTED_WATER_LOW' THEN 'ABORTED_WATER_LOW'
    WHEN 'EMERGENCY_STOPPED' THEN 'EMERGENCY_STOPPED'
    ELSE NULL
  END;

  IF v_outcome IS NULL THEN
    RETURN;
  END IF;

  SELECT id, started_at
  INTO v_active_id, v_active_start
  FROM public.spray_cycles
  WHERE device_id = v_device
    AND outcome = 'ACTIVE'
  ORDER BY started_at DESC
  LIMIT 1;

  IF v_active_id IS NOT NULL THEN
    UPDATE public.spray_cycles
    SET
      ended_at = NOW(),
      duration_sec = COALESCE(
        v_duration,
        GREATEST(0, ROUND(EXTRACT(EPOCH FROM (NOW() - v_active_start)))::integer)
      ),
      end_temp_c = COALESCE(v_temp_c, end_temp_c),
      outcome = v_outcome
    WHERE id = v_active_id;
  END IF;
END;
$$;

-- 3. Close any active cycle if ESP32 disconnects unexpectedly (`$events/client_disconnected`)
CREATE OR REPLACE FUNCTION public.handle_device_disconnect(
  p_device_id text,
  p_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_device text := COALESCE(NULLIF(TRIM(p_device_id), ''), 'SPRAYER-01');
BEGIN
  UPDATE public.spray_cycles
  SET
    ended_at = NOW(),
    duration_sec = GREATEST(0, ROUND(EXTRACT(EPOCH FROM (NOW() - started_at)))::integer),
    outcome = 'INTERRUPTED'
  WHERE device_id = v_device
    AND outcome = 'ACTIVE';
END;
$$;

-- 4. Lock down PostgREST access: enable RLS (no public policies) and allow ONLY service_role to execute RPCs
ALTER TABLE public.telemetry_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spray_cycles ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON FUNCTION public.ingest_telemetry(text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_spray_event(text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.handle_device_disconnect(text, text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.ingest_telemetry(text, jsonb) FROM anon;
    REVOKE ALL ON FUNCTION public.record_spray_event(text, jsonb) FROM anon;
    REVOKE ALL ON FUNCTION public.handle_device_disconnect(text, text) FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.ingest_telemetry(text, jsonb) FROM authenticated;
    REVOKE ALL ON FUNCTION public.record_spray_event(text, jsonb) FROM authenticated;
    REVOKE ALL ON FUNCTION public.handle_device_disconnect(text, text) FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.ingest_telemetry(text, jsonb) TO service_role;
    GRANT EXECUTE ON FUNCTION public.record_spray_event(text, jsonb) TO service_role;
    GRANT EXECUTE ON FUNCTION public.handle_device_disconnect(text, text) TO service_role;
  END IF;
END
$$;
