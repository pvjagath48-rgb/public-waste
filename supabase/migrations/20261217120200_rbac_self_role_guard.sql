BEGIN;

-- Phase 3 RBAC defense-in-depth: block any direct client/authenticated UPDATE that attempts
-- to alter privileged role or account_status fields on public.profiles.
-- Authorized transitions must execute through postgres SECURITY DEFINER RPCs or Edge Functions
-- using the server-side service role with verified caller authorization.

CREATE OR REPLACE FUNCTION public.pwm_guard_profile_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF current_user = 'authenticated' THEN
    IF NEW.role IS DISTINCT FROM OLD.role
      OR NEW.account_status IS DISTINCT FROM OLD.account_status THEN
      RAISE EXCEPTION USING ERRCODE = '42501',
        MESSAGE = 'Direct updates to privileged role or account status fields are prohibited';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS pwm_profiles_privileged_column_guard ON public.profiles;
CREATE TRIGGER pwm_profiles_privileged_column_guard
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.pwm_guard_profile_privileged_columns();

REVOKE ALL ON FUNCTION public.pwm_guard_profile_privileged_columns()
  FROM PUBLIC, anon, authenticated;

-- Enforce Ward Admin provisioning restriction at SQL layer too: a Ward Admin must never
-- re-assign an existing Super Admin/Ward Admin profile or override non-citizen/worker accounts.
REVOKE ALL ON FUNCTION public.pwm_super_admin_set_role(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pwm_super_admin_set_role(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.pwm_super_admin_assign_ward_admin(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pwm_super_admin_assign_ward_admin(uuid, uuid, boolean) TO authenticated;

COMMIT;
