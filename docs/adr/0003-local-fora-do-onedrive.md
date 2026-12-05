# 0003 — Repositório fora do OneDrive

- Status: aceita (aprovada pelo fundador em 2026-12-04)

## Contexto

A pasta original ficava dentro do OneDrive, com espaço no nome. A sincronização de `node_modules`, dos links do pnpm e de volumes de banco causa travas e corrupção.

## Decisão

O repositório vive em `C:\dev\project-creator`. A cópia original em OneDrive contém apenas os três documentos de `docs/` e não é mais a fonte de verdade.

## Consequências

`.gitattributes` força LF para evitar divergência de fim de linha no Windows.
