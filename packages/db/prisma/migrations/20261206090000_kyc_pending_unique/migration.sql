-- No máximo uma verificação em andamento por criador (cliques repetidos, duas abas).
CREATE UNIQUE INDEX "KycVerification_one_pending_per_creator"
  ON "KycVerification" ("creatorId") WHERE status = 'PENDING';
