import { registerHooks } from "node:module";
import { ExtensionlessImports } from "./extensionless-imports.ts";

new ExtensionlessImports(registerHooks).register();
