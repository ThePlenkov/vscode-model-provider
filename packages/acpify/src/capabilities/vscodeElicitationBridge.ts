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

function cancel(): acp.CreateElicitationResponse {
  return { action: "cancel" };
}

function labelFor(schema: PropertySchema, key: string): string {
  return schema.title ?? key;
}

function choices(schema: PropertySchema): string[] | undefined {
  if (schema.type !== "string") return undefined;
  if (schema.oneOf?.length) return schema.oneOf.map((option) => option.const);
  if (schema.enum?.length) return schema.enum;
  return undefined;
}

async function promptString(
  key: string,
  schema: PropertySchema,
  breadcrumb: string,
): Promise<string | undefined> {
  const title = labelFor(schema, key);
  const options = choices(schema);
  if (options) {
    const pick = await vscode.window.showQuickPick(
      options.map((value) => ({ label: value })),
      { title, placeHolder: breadcrumb },
    );
    return pick?.label;
  }
  const input: vscode.InputBoxOptions = { title, placeHolder: breadcrumb };
  if (schema.description) input.prompt = schema.description;
  if (schema.type === "string" && schema.default) input.value = schema.default;
  return vscode.window.showInputBox(input);
}

async function promptValue(
  key: string,
  schema: PropertySchema,
  breadcrumb: string,
): Promise<acp.ElicitationContentValue | undefined> {
  if (schema.type === "boolean") {
    const pick = await vscode.window.showQuickPick(
      [
        { label: "true" },
        { label: "false" },
      ],
      { title: labelFor(schema, key), placeHolder: breadcrumb },
    );
    return pick ? pick.label === "true" : undefined;
  }

  if (schema.type === "number" || schema.type === "integer") {
    const inputOptions: vscode.InputBoxOptions = {
      title: labelFor(schema, key),
      placeHolder: breadcrumb,
    };
    if (schema.description) inputOptions.prompt = schema.description;
    if (schema.default != null) inputOptions.value = String(schema.default);
    const input = await vscode.window.showInputBox(inputOptions);
    if (input === undefined) return undefined;
    const value = schema.type === "integer" ? Number.parseInt(input, 10) : Number(input);
    return Number.isNaN(value) ? undefined : value;
  }

  if (schema.type === "array") {
    const items = "enum" in schema.items
      ? schema.items.enum
      : schema.items.anyOf.map((option) => option.const);
    const picks = await vscode.window.showQuickPick(
      items.map((value) => ({ label: value })),
      { title: labelFor(schema, key), placeHolder: breadcrumb, canPickMany: true },
    );
    return picks?.map((pick) => pick.label);
  }

  return promptString(key, schema, breadcrumb);
}

async function createForm(
  req: acp.CreateElicitationRequest & { mode: "form" },
  signal?: AbortSignal,
): Promise<acp.CreateElicitationResponse> {
  const properties = req.requestedSchema.properties ?? {};
  const entries = Object.entries(properties);
  const content: Content = {};

  for (const [index, [key, schema]] of entries.entries()) {
    if (signal?.aborted) return cancel();
    const breadcrumb = entries.length > 1 ? `[${index + 1}/${entries.length}] ${req.message}` : req.message;
    const value = await promptValue(key, schema, breadcrumb);
    if (value === undefined) return cancel();
    content[key] = value;
  }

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
