"use client";
import { useEffect } from "react";
import { detectRenderer } from "./renderers/types";
import { CONFIGURATOR_3D } from "./flags";
import { initialLook, lookFiles, warm } from "./models";

/**
 * Начинает скачивать модели образа сразу после гидрации, параллельно с чанком three.js
 * (ThreeRenderer грузится динамически и иначе запросил бы GLB только после своего кода).
 * Ничего не рисует; в фото-режиме ничего не делает.
 */
export default function ModelPreload() {
  useEffect(() => {
    // по умолчанию примерочная на фото: GLB качаем заранее только для ссылки сразу в 3D (?v=3d)
    if (!CONFIGURATOR_3D || detectRenderer() !== "three" || new URLSearchParams(window.location.search).get("v") !== "3d") return;
    for (const u of lookFiles(initialLook(window.location.search))) void warm(u, "high");
  }, []);
  return null;
}
