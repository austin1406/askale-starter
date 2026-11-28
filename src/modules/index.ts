import { coreFunctions } from "./core";
import { automationFunctions } from "./automations";

/** Every background job, served to Inngest at /api/inngest. */
export const functions = [...coreFunctions, ...automationFunctions];
