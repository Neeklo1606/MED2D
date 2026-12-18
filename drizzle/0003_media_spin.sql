-- кадры обзора 360, загруженные из админки (одна строка на кадр, sort = номер кадра)
ALTER TYPE "public"."media_kind" ADD VALUE IF NOT EXISTS 'spin';
