ALTER TABLE public.foros
ADD COLUMN IF NOT EXISTS ubicacion_campus text,
ADD COLUMN IF NOT EXISTS es_anonimo boolean DEFAULT false,
ADD COLUMN IF NOT EXISTS encuesta_opciones jsonb DEFAULT '[]'::jsonb;

ALTER TABLE public.respuestas
ADD COLUMN IF NOT EXISTS es_solucion boolean DEFAULT false;