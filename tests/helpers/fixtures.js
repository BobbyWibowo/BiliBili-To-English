import { test as base, expect } from "@playwright/test";
import { launchExtension } from "./extension.js";

export const test = base.extend({
  extension: async ({}, use) => {
    const extension = await launchExtension();
    await use(extension);
    await extension.close();
  },
});

export { expect };
