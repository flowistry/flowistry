#!/usr/bin/env node
import { createInterface } from "node:readline/promises";
import { hostname } from "node:os";
import { Command } from "commander";
import { FlowistryClient, apiBaseUrl } from "@flowistry/core";
import { clearCredentials, loadCredentials, saveCredentials } from "./credentials.js";

const SERVER_URL = process.env.SERVER_URL ?? "http://localhost:8080";

/** Token precedence: FLOWISTRY_TOKEN env > credentials file (from `flowistry login`). */
function resolveToken(): string | undefined {
  if (process.env.FLOWISTRY_TOKEN !== undefined) return process.env.FLOWISTRY_TOKEN;
  const creds = loadCredentials();
  if (creds === undefined) return undefined;
  if (creds.serverUrl !== SERVER_URL) {
    console.warn(`note: stored credentials are for ${creds.serverUrl}, not ${SERVER_URL}`);
    return undefined;
  }
  return creds.token;
}

function client(): FlowistryClient {
  const token = resolveToken();
  return new FlowistryClient({ baseUrl: apiBaseUrl(SERVER_URL), ...(token !== undefined ? { token } : {}) });
}

const program = new Command();
program
  .name("flowistry")
  .description("Flowistry — the AI software factory CLI")
  .version("0.0.0");

program
  .command("status")
  .description("Check sync server connectivity")
  .action(async () => {
    try {
      const health = await client().health();
      console.log(`server ${SERVER_URL} → ${health.status} (uptime ${Math.round(health.uptime)}s)`);
    } catch (err) {
      console.error(`server ${SERVER_URL} unreachable:`, err instanceof Error ? err.message : err);
      process.exitCode = 1;
    }
  });

program
  .command("login")
  .description("Sign in and store an API token in ~/.config/flowistry/")
  .option("-e, --email <email>", "email (prompted when omitted)")
  .option("-p, --password <password>", "password (prompted when omitted)")
  .action(async (opts: { email?: string; password?: string }) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const email = opts.email ?? (await rl.question("email: "));
    const password = opts.password ?? (await rl.question("password: "));
    rl.close();
    try {
      const res = await new FlowistryClient({ baseUrl: apiBaseUrl(SERVER_URL) }).login({
        email,
        password,
        tokenName: `cli@${hostname()}`,
      });
      if (res.apiToken === undefined) throw new Error("server did not return an API token");
      saveCredentials({ serverUrl: SERVER_URL, token: res.apiToken.token });
      console.log(`welcome ${res.user.name} <${res.user.email}> — roles: ${res.user.roles.join(", ") || "none"}`);
      console.log(`token stored in ~/.config/flowistry/credentials.json`);
    } catch (err) {
      console.error("login failed:", err instanceof Error ? err.message : err);
      process.exitCode = 1;
    }
  });

program
  .command("me")
  .description("Show the authenticated user, roles and permissions")
  .action(async () => {
    try {
      const ctx = await client().me();
      console.log(`${ctx.user.name} <${ctx.user.email}> [${ctx.user.status}]`);
      console.log(`roles:       ${ctx.user.roles.join(", ") || "none"}`);
      console.log(`permissions: ${ctx.permissions.join(", ")}`);
    } catch (err) {
      console.error("not signed in:", err instanceof Error ? err.message : err);
      process.exitCode = 1;
    }
  });

program
  .command("logout")
  .description("Remove locally stored credentials")
  .action(() => {
    clearCredentials();
    console.log("credentials removed (revoke the token itself with `flowistry tokens revoke <id>`)");
  });

program
  .command("tokens")
  .argument("[action]", "list | revoke", "list")
  .argument("[id]", "token id to revoke")
  .description("Manage your API tokens")
  .action(async (action: string, id?: string) => {
    const c = client();
    try {
      if (action === "list") {
        const tokens = await c.listTokens();
        if (tokens.length === 0) {
          console.log("no tokens");
          return;
        }
        for (const t of tokens) {
          const scopes = t.scopes.length > 0 ? t.scopes.join(",") : "full";
          console.log(`${t.id}  ${t.name.padEnd(16)} ${scopes}  (created ${t.createdAt.slice(0, 10)})`);
        }
      } else if (action === "revoke") {
        if (id === undefined) throw new Error("usage: flowistry tokens revoke <id>");
        await c.revokeToken(id);
        console.log(`revoked ${id}`);
      } else {
        console.log(`tokens ${action}: not implemented`);
      }
    } catch (err) {
      console.error("tokens failed:", err instanceof Error ? err.message : err);
      process.exitCode = 1;
    }
  });

program
  .command("orgs")
  .argument("[action]", "list", "list")
  .description("List organizations")
  .action(async (action: string) => {
    if (action !== "list") {
      console.log(`orgs ${action}: not implemented`);
      return;
    }
    try {
      const res = await client().listOrgs();
      if (res.items.length === 0) {
        console.log("no organizations yet");
        return;
      }
      for (const o of res.items) {
        console.log(`${o.slug.padEnd(20)} ${o.name}${o.description ? ` — ${o.description}` : ""}`);
      }
    } catch (err) {
      console.error("failed to list orgs:", err instanceof Error ? err.message : err);
      process.exitCode = 1;
    }
  });

program
  .command("projects")
  .argument("[action]", "list", "list")
  .argument("[org]", "organization slug (all orgs when omitted)")
  .description("List projects")
  .action(async (action: string, org?: string) => {
    if (action !== "list") {
      console.log(`projects ${action}: not implemented`);
      return;
    }
    try {
      const res = await client().listProjects(org);
      if (res.items.length === 0) {
        console.log("no projects yet");
        return;
      }
      for (const p of res.items) {
        console.log(`${p.slug.padEnd(20)} ${p.name}${p.description ? ` — ${p.description}` : ""}`);
      }
    } catch (err) {
      console.error("failed to list projects:", err instanceof Error ? err.message : err);
      process.exitCode = 1;
    }
  });

program
  .command("tasks")
  .argument("[action]", "list | create", "list")
  .description("Task commands (full workflow in M1)")
  .action(async (action: string) => {
    if (action !== "list") {
      console.log(`tasks ${action}: not implemented until M1`);
      return;
    }
    try {
      const res = await client().listTasks();
      if (res.items.length === 0) {
        console.log("no tasks yet");
        return;
      }
      for (const t of res.items) {
        console.log(`${t.id}  ${t.status.padEnd(12)} ${t.title}`);
      }
    } catch (err) {
      console.error("failed to list tasks:", err instanceof Error ? err.message : err);
      process.exitCode = 1;
    }
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(err);
  process.exit(1);
});
