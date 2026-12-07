BEGIN;

ALTER TABLE public.documentos_contrato
    ADD COLUMN IF NOT EXISTS nombre_archivo TEXT,
    ADD COLUMN IF NOT EXISTS mime_type TEXT,
    ADD COLUMN IF NOT EXISTS tamano_bytes BIGINT,
    ADD COLUMN IF NOT EXISTS usuario_id BIGINT;

-- Identificar el documento que ya estaba almacenado.
UPDATE public.documentos_contrato
SET
    nombre_archivo = COALESCE(
        NULLIF(nombre_archivo, ''),
        'documento_legacy_' || id || '.bin'
    ),
    mime_type = COALESCE(
        NULLIF(mime_type, ''),
        'application/octet-stream'
    ),
    tamano_bytes = COALESCE(
        tamano_bytes,
        octet_length(document)::BIGINT
    );

ALTER TABLE public.documentos_contrato
    ALTER COLUMN nombre_archivo SET NOT NULL,
    ALTER COLUMN mime_type SET NOT NULL,
    ALTER COLUMN tamano_bytes SET NOT NULL;

-- Relacionar cada documento con el usuario que lo subió.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'documentos_contrato_usuario_id_fkey'
          AND conrelid = 'public.documentos_contrato'::regclass
    ) THEN
        ALTER TABLE public.documentos_contrato
        ADD CONSTRAINT documentos_contrato_usuario_id_fkey
        FOREIGN KEY (usuario_id)
        REFERENCES public.usuarios(id)
        ON DELETE SET NULL;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_documentos_contrato_contract_id
    ON public.documentos_contrato(contract_id);

CREATE INDEX IF NOT EXISTS idx_documentos_contrato_usuario_id
    ON public.documentos_contrato(usuario_id);

COMMIT;