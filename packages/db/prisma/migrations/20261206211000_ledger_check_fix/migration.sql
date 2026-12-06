-- Corrige pc_ledger_check_transaction: num CASE, o PL/pgSQL avalia NEW."transactionId" também
-- quando o gatilho vem de "LedgerTransaction" (que não tem essa coluna). Com IF, cada ramo só
-- é avaliado na tabela certa.
CREATE OR REPLACE FUNCTION public.pc_ledger_check_transaction() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  tx_id uuid;
  entry_count integer;
  entry_sum bigint;
  tx_kind text;
BEGIN
  IF TG_TABLE_NAME = 'LedgerEntry' THEN
    tx_id := NEW."transactionId";
  ELSE
    tx_id := NEW."id";
  END IF;
  SELECT count(*), coalesce(sum("amountCents"), 0) INTO entry_count, entry_sum
    FROM "LedgerEntry" WHERE "transactionId" = tx_id;
  IF entry_count < 2 THEN
    RAISE EXCEPTION 'transação do ledger % precisa de ao menos dois lançamentos', tx_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF entry_sum <> 0 THEN
    RAISE EXCEPTION 'lançamentos da transação % somam % (devem somar zero)', tx_id, entry_sum
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT "kind"::text INTO tx_kind FROM "LedgerTransaction" WHERE "id" = tx_id;
  IF tx_kind = 'PAYMENT_CAPTURED'
     AND NOT EXISTS (SELECT 1 FROM "RevenueSplit" WHERE "transactionId" = tx_id) THEN
    RAISE EXCEPTION 'pagamento % sem divisão de valores', tx_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;
