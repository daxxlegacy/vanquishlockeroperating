// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Public: answers only whether a plant code has public pages. No plant data is returned.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { activePlantCode, activePlantExists } from "./public-plant.server";

export const publicPlantExists = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ code: z.string().max(32).regex(/^P[0-9]+[A-Z]*$/) }).parse(d))
  .handler(async ({ data }) => activePlantExists(data.code));

export const publicPlantTitleCode = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ code: z.string().max(32).regex(/^P[0-9]+[A-Z]*$/) }).parse(d))
  .handler(async ({ data }) => activePlantCode(data.code));
