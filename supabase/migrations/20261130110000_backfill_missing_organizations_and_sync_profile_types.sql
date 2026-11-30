-- =====================================================================
-- MIGRACIÓN IDEMPOTENTE:
-- 1. Reforzar handle_new_user() para normalizar profile_type acorde al role
--    y garantizar creación de fila en public.organizations para 'lider' y 'entidad_profesional'.
-- 2. Sincronizar role <-> profile_type en cuentas existentes de public.profiles.
-- 3. Backfill idempotente en public.organizations para comunidades y organizaciones
--    creadas antes del trigger server-side (ej. cuentas con confirmación de email).
-- =====================================================================
-- AUDITORÍA PREVIA SOLO-LECTURA (opcional, ejecutar antes para inspeccionar):
--
--   SELECT
--     p.id,
--     p.email,
--     p.full_name,
--     p.role,
--     p.profile_type,
--     p.community_type,
--     o.id AS org_id,
--     o.org_name,
--     o.organization_type
--   FROM public.profiles p
--   LEFT JOIN public.organizations o ON o.user_id = p.id
--   WHERE LOWER(COALESCE(p.profile_type, '')) IN ('organizacion', 'liderazgo')
--      OR LOWER(COALESCE(p.role, '')) IN ('entidad_profesional', 'lider')
--   ORDER BY p.created_at DESC;
-- =====================================================================

-- 1. Reforzar trigger handle_new_user() manteniendo whitelist, postulación a moderador y voluntarios
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  v_requested_role TEXT;
  v_profile_type TEXT;
  v_safe_role TEXT;
  v_safe_mod_status TEXT;
  v_org_name TEXT;
  v_org_type TEXT;
  v_org_desc TEXT;
  v_org_web TEXT;
  v_org_addr TEXT;
  v_lat_raw TEXT;
  v_lng_raw TEXT;
  v_org_lat DOUBLE PRECISION;
  v_org_lng DOUBLE PRECISION;
  v_org_doc_type TEXT;
  v_org_doc_num TEXT;
  v_org_phone TEXT;
  v_org_wa TEXT;
  v_org_email TEXT;
BEGIN
  v_requested_role := LOWER(TRIM(COALESCE(NEW.raw_user_meta_data->>'role', 'voluntario')));
  v_profile_type := LOWER(TRIM(COALESCE(NEW.raw_user_meta_data->>'profile_type', 'persona')));

  IF v_requested_role IN ('voluntario', 'regular', 'entidad_profesional', 'lider') THEN
    v_safe_role := v_requested_role;
    IF v_safe_role = 'voluntario' AND (
      UPPER(TRIM(COALESCE(NEW.raw_user_meta_data->>'moderation_status', ''))) = 'PENDING'
      OR NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'volunteer_connection_type', '')), '') IS NOT NULL
    ) THEN
      v_safe_mod_status := 'PENDING';
    ELSE
      v_safe_mod_status := 'APPROVED';
    END IF;
  ELSIF v_requested_role IN ('moderador', 'moderator') THEN
    v_safe_role := 'moderador';
    -- Postulación pública a moderador: SIEMPRE PENDING hasta aprobación explícita de un ADMIN
    v_safe_mod_status := 'PENDING';
  ELSE
    -- Bloquea cualquier intento de auto-asignarse ADMIN / ADMINISTRADOR u otro rol
    v_safe_role := 'voluntario';
    v_safe_mod_status := 'APPROVED';
  END IF;

  -- Alinear profile_type y role para cuentas de organización y comunidad
  IF v_safe_role = 'lider' AND v_profile_type IN ('', 'persona', 'individual') THEN
    v_profile_type := 'liderazgo';
  ELSIF v_safe_role = 'entidad_profesional' AND v_profile_type IN ('', 'persona', 'individual') THEN
    v_profile_type := 'organizacion';
  ELSIF v_profile_type = 'organizacion' AND v_safe_role = 'voluntario' THEN
    v_safe_role := 'entidad_profesional';
  ELSIF v_profile_type = 'liderazgo' AND v_safe_role = 'voluntario' THEN
    v_safe_role := 'lider';
  END IF;

  INSERT INTO public.profiles (
    id,
    email,
    first_name,
    last_name,
    full_name,
    phone_country_code,
    phone_number,
    phone,
    whatsapp,
    document_type,
    document_number,
    cargo,
    community_type,
    country,
    department,
    city,
    is_auto_detected_location,
    role,
    profile_type,
    accept_terms,
    terms_accepted_at,
    moderator_community_collective,
    moderator_motivation,
    moderation_status,
    volunteer_connection_type,
    volunteer_notes,
    preferred_contact_method,
    is_verified,
    show_in_directory
  )
  VALUES (
    NEW.id,
    NEW.email,
    NEW.raw_user_meta_data->>'first_name',
    NEW.raw_user_meta_data->>'last_name',
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''), NULLIF(TRIM(NEW.raw_user_meta_data->>'first_name'), ''), 'Usuario'),
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'phone_country_code'), ''), '+57'),
    NEW.raw_user_meta_data->>'phone_number',
    COALESCE(NEW.raw_user_meta_data->>'phone', NEW.raw_user_meta_data->>'phone_number'),
    NEW.raw_user_meta_data->>'whatsapp',
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'document_type'), ''), 'cedula'),
    NEW.raw_user_meta_data->>'document_number',
    NEW.raw_user_meta_data->>'cargo',
    NEW.raw_user_meta_data->>'community_type',
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'country'), ''), 'Colombia'),
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'department'), ''), 'Valle del Cauca'),
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'city'), ''), 'Cali'),
    COALESCE((NEW.raw_user_meta_data->>'is_auto_detected_location')::boolean, true),
    v_safe_role,
    COALESCE(NULLIF(v_profile_type, ''), 'persona'),
    COALESCE((NEW.raw_user_meta_data->>'accept_terms')::boolean, true),
    NOW(),
    NEW.raw_user_meta_data->>'moderator_community_collective',
    NEW.raw_user_meta_data->>'moderator_motivation',
    v_safe_mod_status,
    NEW.raw_user_meta_data->>'volunteer_connection_type',
    NEW.raw_user_meta_data->>'volunteer_notes',
    NEW.raw_user_meta_data->>'preferred_contact_method',
    FALSE,
    TRUE
  )
  ON CONFLICT (id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    phone = EXCLUDED.phone,
    whatsapp = EXCLUDED.whatsapp,
    document_type = EXCLUDED.document_type,
    document_number = EXCLUDED.document_number,
    cargo = EXCLUDED.cargo,
    community_type = EXCLUDED.community_type,
    country = EXCLUDED.country,
    department = EXCLUDED.department,
    city = EXCLUDED.city,
    volunteer_connection_type = COALESCE(EXCLUDED.volunteer_connection_type, public.profiles.volunteer_connection_type),
    volunteer_notes = COALESCE(EXCLUDED.volunteer_notes, public.profiles.volunteer_notes),
    preferred_contact_method = COALESCE(EXCLUDED.preferred_contact_method, public.profiles.preferred_contact_method),
    updated_at = NOW();

  -- Crear fila inicial en public.organizations desde servidor (no depende de sesión activa post-signUp)
  IF v_profile_type IN ('organizacion', 'liderazgo')
     OR v_safe_role IN ('entidad_profesional', 'lider')
     OR NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'org_name', '')), '') IS NOT NULL THEN

    v_org_name := COALESCE(
      NULLIF(TRIM(NEW.raw_user_meta_data->>'org_name'), ''),
      NULLIF(TRIM(NEW.raw_user_meta_data->>'moderator_community_collective'), ''),
      NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''),
      'Organización sin nombre'
    );
    v_org_type := COALESCE(
      NULLIF(TRIM(NEW.raw_user_meta_data->>'organization_type'), ''),
      NULLIF(TRIM(NEW.raw_user_meta_data->>'community_type'), ''),
      CASE WHEN v_profile_type = 'liderazgo' THEN 'Junta de acción comunal' ELSE 'ONG' END
    );
    v_org_desc := NULLIF(TRIM(COALESCE(
      NEW.raw_user_meta_data->>'org_description',
      NEW.raw_user_meta_data->>'moderator_motivation',
      ''
    )), '');
    v_org_web := NULLIF(TRIM(COALESCE(
      NEW.raw_user_meta_data->>'org_website',
      NEW.raw_user_meta_data->>'website_or_social',
      ''
    )), '');
    v_org_addr := NULLIF(TRIM(COALESCE(
      NEW.raw_user_meta_data->>'search_address',
      NEW.raw_user_meta_data->>'address',
      ''
    )), '');

    v_lat_raw := TRIM(COALESCE(NEW.raw_user_meta_data->>'latitude', ''));
    IF v_lat_raw ~ '^-?[0-9]+(\.[0-9]+)?$' THEN
      v_org_lat := v_lat_raw::DOUBLE PRECISION;
    END IF;

    v_lng_raw := TRIM(COALESCE(NEW.raw_user_meta_data->>'longitude', ''));
    IF v_lng_raw ~ '^-?[0-9]+(\.[0-9]+)?$' THEN
      v_org_lng := v_lng_raw::DOUBLE PRECISION;
    END IF;

    v_org_doc_type := CASE
      WHEN v_profile_type = 'liderazgo' THEN 'soporte'
      ELSE COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'document_type'), ''), 'nit')
    END;
    v_org_doc_num := CASE
      WHEN v_profile_type = 'liderazgo' THEN COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'document_number'), ''), 'Comunidad')
      ELSE NULLIF(TRIM(NEW.raw_user_meta_data->>'document_number'), '')
    END;
    v_org_phone := NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'phone', NEW.raw_user_meta_data->>'phone_number', '')), '');
    v_org_wa := NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'whatsapp', v_org_phone, '')), '');
    v_org_email := COALESCE(NULLIF(TRIM(NEW.email), ''), NULLIF(TRIM(NEW.raw_user_meta_data->>'email'), ''));

    INSERT INTO public.organizations (
      user_id,
      org_name,
      organization_type,
      description,
      website_or_social,
      address,
      latitude,
      longitude,
      document_type,
      document_number,
      contact_phone,
      contact_whatsapp,
      contact_email,
      is_verified,
      show_in_directory
    )
    VALUES (
      NEW.id,
      v_org_name,
      v_org_type,
      v_org_desc,
      v_org_web,
      v_org_addr,
      v_org_lat,
      v_org_lng,
      v_org_doc_type,
      v_org_doc_num,
      v_org_phone,
      v_org_wa,
      v_org_email,
      FALSE,
      TRUE
    )
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  -- Vincular automáticamente miembros agregados previamente por su correo
  UPDATE public.organization_members
  SET user_id = NEW.id
  WHERE LOWER(email) = LOWER(NEW.email) AND user_id IS NULL;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 2. Sincronizar role <-> profile_type en cuentas existentes de public.profiles
UPDATE public.profiles
SET
  profile_type = 'organizacion',
  updated_at = NOW()
WHERE LOWER(COALESCE(role, '')) = 'entidad_profesional'
  AND LOWER(COALESCE(profile_type, 'persona')) IN ('', 'persona', 'individual');

UPDATE public.profiles
SET
  profile_type = 'liderazgo',
  updated_at = NOW()
WHERE LOWER(COALESCE(role, '')) = 'lider'
  AND LOWER(COALESCE(profile_type, 'persona')) IN ('', 'persona', 'individual');

UPDATE public.profiles
SET
  role = 'entidad_profesional',
  updated_at = NOW()
WHERE LOWER(COALESCE(profile_type, '')) = 'organizacion'
  AND LOWER(COALESCE(role, '')) = 'voluntario';

-- 3. Backfill idempotente en public.organizations para cuentas legítimas sin fila en organizations
--    (incluye cuentas de comunidad/organización creadas antes del trigger server-side)
INSERT INTO public.organizations (
  user_id,
  org_name,
  organization_type,
  description,
  address,
  document_type,
  document_number,
  contact_phone,
  contact_whatsapp,
  contact_email,
  is_verified,
  show_in_directory
)
SELECT
  p.id,
  COALESCE(
    NULLIF(TRIM(p.moderator_community_collective), ''),
    NULLIF(TRIM(p.full_name), ''),
    CASE
      WHEN LOWER(COALESCE(p.profile_type, '')) = 'liderazgo' OR LOWER(COALESCE(p.role, '')) = 'lider'
        THEN 'Comunidad sin nombre'
      ELSE 'Organización sin nombre'
    END
  ),
  COALESCE(
    NULLIF(TRIM(p.community_type), ''),
    CASE
      WHEN LOWER(COALESCE(p.profile_type, '')) = 'liderazgo' OR LOWER(COALESCE(p.role, '')) = 'lider'
        THEN 'Barrio o comuna'
      ELSE 'Organización u ONG'
    END
  ),
  NULLIF(TRIM(p.moderator_motivation), ''),
  NULLIF(TRIM(CONCAT_WS(', ', NULLIF(TRIM(p.city), ''), NULLIF(TRIM(p.department), ''))), ''),
  CASE
    WHEN LOWER(COALESCE(p.profile_type, '')) = 'liderazgo' OR LOWER(COALESCE(p.role, '')) = 'lider'
      THEN 'soporte'
    ELSE COALESCE(NULLIF(TRIM(p.document_type), ''), 'nit')
  END,
  CASE
    WHEN LOWER(COALESCE(p.profile_type, '')) = 'liderazgo' OR LOWER(COALESCE(p.role, '')) = 'lider'
      THEN COALESCE(NULLIF(TRIM(p.document_number), ''), 'Comunidad')
    ELSE NULLIF(TRIM(p.document_number), '')
  END,
  NULLIF(TRIM(COALESCE(p.phone, p.phone_number, '')), ''),
  NULLIF(TRIM(COALESCE(p.whatsapp, p.phone, p.phone_number, '')), ''),
  NULLIF(TRIM(p.email), ''),
  COALESCE(p.is_verified, FALSE),
  COALESCE(p.show_in_directory, TRUE)
FROM public.profiles p
LEFT JOIN public.organizations o ON o.user_id = p.id
WHERE o.id IS NULL
  AND (
    LOWER(COALESCE(p.profile_type, '')) IN ('organizacion', 'liderazgo')
    OR LOWER(COALESCE(p.role, '')) IN ('entidad_profesional', 'lider')
  )
ON CONFLICT (user_id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
