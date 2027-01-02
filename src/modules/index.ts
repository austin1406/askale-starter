import { coreFunctions } from "./core";
import { automationFunctions } from "./automations";
import { crmFunctions } from "./crm";
import { ownerAssistantFunctions } from "./owner-assistant";

/** Every background job, served to Inngest at /api/inngest. */
export const functions = [...coreFunctions, ...automationFunctions, ...crmFunctions, ...ownerAssistantFunctions];
