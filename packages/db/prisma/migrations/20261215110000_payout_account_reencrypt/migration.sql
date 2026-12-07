-- Rotação da chave de criptografia (runbook de vazamento de credencial): os dados de
-- recebimento continuam imutáveis, mas podem ser recifrados com uma chave MAIS NOVA.
-- Só os campos cifrados mudam; o resto da linha precisa ficar igual.

-- Versão da chave no formato do DataEncryptor: "v<versão>.<iv>.<cifrado>.<tag>".
CREATE FUNCTION public.pc_key_version(payload text) RETURNS integer
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT CASE WHEN payload ~ '^v[0-9]+\.' THEN substring(payload FROM '^v([0-9]+)\.')::integer END
$$;

CREATE OR REPLACE FUNCTION public.pc_payout_account_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Recifragem: só os campos cifrados mudam, nenhum para versão menor, ao menos um para maior.
  IF (to_jsonb(NEW) - 'documentEncrypted' - 'pixKeyEncrypted')
       = (to_jsonb(OLD) - 'documentEncrypted' - 'pixKeyEncrypted')
     AND public.pc_key_version(NEW."documentEncrypted") >= public.pc_key_version(OLD."documentEncrypted")
     AND public.pc_key_version(NEW."pixKeyEncrypted") >= public.pc_key_version(OLD."pixKeyEncrypted")
     AND (public.pc_key_version(NEW."documentEncrypted") > public.pc_key_version(OLD."documentEncrypted")
          OR public.pc_key_version(NEW."pixKeyEncrypted") > public.pc_key_version(OLD."pixKeyEncrypted"))
  THEN
    RETURN NEW;
  END IF;
  IF OLD."replacedAt" IS NOT NULL OR NEW."replacedAt" IS NULL
     OR (to_jsonb(NEW) - 'replacedAt') <> (to_jsonb(OLD) - 'replacedAt') THEN
    RAISE EXCEPTION 'dados de recebimento % não mudam: cadastre novos', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
