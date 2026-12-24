import { defineConfig } from "tsdown";
import baseConfig from "../../tsdown.config.base.ts";

export default defineConfig({
  ...baseConfig,
  entry: {
    index: "./src/index.ts",
    "provider/barebone": "./src/provider/barebone.ts",
    "capabilities/vscodeFsBridge": "./src/capabilities/vscodeFsBridge.ts",
    "capabilities/vscodeTerminalBridge": "./src/capabilities/vscodeTerminalBridge.ts",
    "capabilities/vscodePermissionBridge": "./src/capabilities/vscodePermissionBridge.ts",
    "capabilities/vscodeElicitationBridge": "./src/capabilities/vscodeElicitationBridge.ts",
  },
});