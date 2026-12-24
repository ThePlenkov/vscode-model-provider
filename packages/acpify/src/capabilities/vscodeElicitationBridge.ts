/**
 * `vscodeElicitationBridge` — reverse-call handler for ACP
 * `unstable_createElicitation`, implemented directly with VS Code's
 * native `showQuickPick` / `showInputBox` primitives.
 *
 * This module intentionally stays reachable only through its own
 * capability sub-entrypoint: it imports the runtime `vscode` module,
 * which is unavailable in plain Node consumers.
 */

import type * as acp from "@agentclientprotocol/sdk";
import * as vscode from "vscode";

type PropertySchema = acp.ElicitationPropertySchema;
type Content = Record<string, acp.ElicitationContentValue>;
type Value = acp.ElicitationContentValue;
type PromptTarget = {
  key: string;
  schema: PropertySchema;
  placeHolder: string;
};

function cancel(): acp.CreateElicitationResponse {
  return { action: "cancel" };
}

function labelFor(schema: PropertySchema, key: string): string {
  return schema.title ?? key;
}

function inputOptions(target: PromptTarget): vscode.InputBoxOptions {
  const { schema } = target;
  return {
    title: labelFor(schema, target.key),
    placeHolder: target.placeHolder,
    ...(schema.description ? { prompt: schema.description } : {}),
    ...("default" in schema && schema.default != null
      ? { value: String(schema.default) }
      : {}),
  };
}

async function pickOne(
  values: string[],
  target: PromptTarget,
): Promise<string | undefined> {
  const pick = await vscode.window.showQuickPick(
    values.map((value) => ({ label: value })),
    {
      title: labelFor(target.schema, target.key),
      placeHolder: target.placeHolder,
    },
  );
  return pick?.label;
}

function stringChoices(schema: PropertySchema): string[] | undefined {
  if (schema.type !== "string") return undefined;
  if (schema.oneOf?.length) return schema.oneOf.map((option) => option.const);
  return schema.enum?.length ? schema.enum : undefined;
}

async function promptString(target: PromptTarget): Promise<string | undefined> {
  const choices = stringChoices(target.schema);
  if (choices) return pickOne(choices, target);
  return vscode.window.showInputBox(inputOptions(target));
}

async function promptBoolean(target: PromptTarget): Promise<boolean | undefined> {
  const value = await pickOne(["true", "false"], target);
  return value === undefined ? undefined : value === "true";
}

async function promptNumber(
  target: PromptTarget & { schema: PropertySchema & { type: "number" | "integer" } },
): Promise<number | undefined> {
  const input = await vscode.window.showInputBox(inputOptions(target));
  if (input === undefined) return undefined;
  const value = target.schema.type === "integer" ? Number.parseInt(input, 10) : Number(input);
  return Number.isNaN(value) ? undefined : value;
}

async function promptArray(
  target: PromptTarget & { schema: PropertySchema & { type: "array" } },
): Promise<string[] | undefined> {
  const values = "enum" in target.schema.items
    ? target.schema.items.enum
    : target.schema.items.anyOf.map((option) => option.const);
  const picks = await vscode.window.showQuickPick(
    values.map((value) => ({ label: value })),
    {
      title: labelFor(target.schema, target.key),
      placeHolder: target.placeHolder,
      canPickMany: true,
    },
  );
  return picks?.map((pick) => pick.label);
}

function promptValue(target: PromptTarget): Promise<Value | undefined> {
  switch (target.schema.type) {
    case "boolean":
      return promptBoolean(target);
    case "number":
    case "integer":
      return promptNumber(target as PromptTarget & { schema: PropertySchema & { type: "number" | "integer" } });
    case "array":
      return promptArray(target as PromptTarget & { schema: PropertySchema & { type: "array" } });
    default:
      return promptString(target);
  }
}

async function createForm(
  req: acp.CreateElicitationRequest & { mode: "form" },
  signal?: AbortSignal,
): Promise<acp.CreateElicitationResponse> {
  const entries = Object.entries(req.requestedSchema.properties ?? {});
  const answers: Array<[string, Value]> = [];

  for (const [index, [key, schema]] of entries.entries()) {
    if (signal?.aborted) return cancel();
    const placeHolder = entries.length > 1
      ? `[${index + 1}/${entries.length}] ${req.message}`
      : req.message;
    const value = await promptValue({ key, schema, placeHolder });
    if (value === undefined) return cancel();
    answers.push([key, value]);
  }

  const content = Object.fromEntries(answers) as Content;
  return { action: "accept", content };
}

export function makeElicitationHandlers(): {
  create: (
    req: acp.CreateElicitationRequest,
    signal?: AbortSignal,
  ) => Promise<acp.CreateElicitationResponse>;
} {
  return {
    async create(req, signal) {
      if (signal?.aborted) return cancel();
      if (req.mode === "url") return { action: "decline" };
      return createForm(req, signal);
    },
  };
}
