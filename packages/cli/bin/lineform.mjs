#!/usr/bin/env node
// Runs the TypeScript source directly until the CLI is published.
import { register } from "tsx/esm/api";

register();
await import("../src/main.ts");
