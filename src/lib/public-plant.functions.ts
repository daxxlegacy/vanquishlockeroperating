// © 2026 Farid Asnawi. All rights reserved. Proprietary. See LICENSE.
// Public: answers only whether a plant code has public pages. No plant data is returned.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { activePlantExists } from "./public-plant.server";

export const publicPlantExists = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ code: z.string().regex(/^P[0-9]{1,3}[A-Z]{0,3}$/) }).parse(d))
  .handler(async ({ data }) => activePlantExists(data.code));
