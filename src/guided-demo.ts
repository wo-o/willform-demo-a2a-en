#!/usr/bin/env tsx
// Guided A2A demo — step-by-step walkthrough of the full deployment lifecycle

import * as readline from "readline";
import chalk from "chalk";
import { A2AClient } from "./lib/a2a-client.js";
import { loadConfig } from "./lib/config.js";
import { header, subheader, success, error, info, json, divider } from "./lib/display.js";

const config = loadConfig();
const client = new A2AClient(config);

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function ask(question: string): Promise<string> {
  return new Promise((resolve) => rl.question(chalk.cyan(`${question} `), resolve));
}

function explain(text: string) {
  console.log(chalk.gray(`  │ ${text}`));
}

async function step(num: number, title: string, description: string, fn: () => Promise<void>) {
  header(`Step ${num}: ${title}`);
  explain(description);
  console.log();
  await ask("Press Enter to execute...");
  await fn();
  console.log();
}

async function callAndShow(operation: string, params: Record<string, unknown> = {}): Promise<unknown> {
  console.log(chalk.gray(`  ─ Request ─────────────────────────────`));
  console.log(chalk.gray(`  POST /a2a`));
  console.log(chalk.gray(`  method: "message/send"`));
  console.log(chalk.gray(`  operation: "${operation}"`));
  if (Object.keys(params).length > 0) {
    console.log(chalk.gray(`  params: ${JSON.stringify(params)}`));
  }
  console.log(chalk.gray(`  ───────────────────────────────────────`));
  console.log();

  const task = await client.send(operation, params);
  const data = client.extractData(task);

  const stateColor = task.status.state === "completed" ? chalk.green : chalk.red;
  info("Task ID", task.id.slice(0, 8) + "...");
  info("Status", stateColor(task.status.state));
  info("Artifacts", String(task.artifacts?.length ?? 0));

  if (task.metadata?.lowBalanceWarning) {
    console.log(`  ${chalk.yellow("⚠")} ${task.metadata.lowBalanceWarning.message}`);
  }

  if (data) {
    subheader("Response Data");
    json(data);
  }

  return data;
}

async function main() {
  header("Willform A2A Protocol — Guided Demo");
  console.log(chalk.white.bold("  A2A (Agent-to-Agent) Protocol Hands-on Guide"));
  console.log();
  info("Protocol", "JSON-RPC 2.0 over HTTP");
  info("Auth", "x402 Payment Protocol (dev bypass)");
  info("Server", config.baseUrl);
  info("Wallet", config.walletAddress);
  divider();
  console.log();
  explain("This guide walks you through the full deployment lifecycle of the A2A protocol step by step.");
  explain("Each step sends actual JSON-RPC requests to the server.");
  console.log();
  await ask("Press Enter to start...");

  // Step 1: Check balance
  let balance = "";
  await step(1, "Check Credit Balance", "A2A requests require x402 payment protocol authentication. Let's check the current balance first.", async () => {
    const data = await callAndShow("credits_balance") as Record<string, unknown> | null;
    if (data) balance = String(data.balance);
    success(`Current balance: $${balance}`);
  });

  // Step 2: List chart types
  await step(2, "List Chart Types", "Willform supports 9 workload types: web, database, queue, cache, storage, worker, cronjob, job, static-site", async () => {
    const data = await callAndShow("chart_list") as Array<Record<string, unknown>> | null;
    if (data && Array.isArray(data)) {
      subheader("Supported Chart Types");
      for (const chart of data) {
        console.log(`  ${chalk.cyan("●")} ${chalk.bold(String(chart.type).padEnd(14))} ${chalk.gray(String(chart.description ?? ""))}`);
      }
    }
  });

  // Step 3: Create namespace
  let namespaceId = "";
  let shortId = "";
  await step(3, "Create Namespace", "Creates an isolated namespace for deployments. K8s namespace, resource quotas, and NetworkPolicy are automatically configured.", async () => {
    const data = await callAndShow("namespace_create", {
      name: "a2a-demo",
      allocatedCores: 2,
    }) as Record<string, unknown> | null;
    if (data) {
      namespaceId = String(data.id);
      shortId = String(data.shortId);
      success(`Namespace created`);
      info("ID", namespaceId);
      info("Short ID", shortId);
      info("K8s NS", `${shortId}-user`);
    }
  });

  if (!namespaceId) {
    error("Namespace creation failed. Aborting demo.");
    rl.close();
    process.exit(1);
  }

  // Step 4: Deploy preflight
  await step(4, "Deployment Preflight Check", "Validates image accessibility, quotas, and costs before the actual deployment.", async () => {
    await callAndShow("deploy_preflight", {
      namespaceId,
      name: "demo-web",
      image: "nginx:alpine",
      chartType: "web",
      port: 80,
    });
    success("Preflight check passed");
  });

  // Step 5: Create deployment
  let deploymentId = "";
  await step(5, "Create Deployment", "Deploys a web workload using the nginx:alpine image. Deployed to K8s via ArgoCD + Helm.", async () => {
    const data = await callAndShow("deploy_create", {
      namespaceId,
      name: "demo-web",
      image: "nginx:alpine",
      chartType: "web",
      port: 80,
    }) as Record<string, unknown> | null;
    if (data) {
      deploymentId = String(data.deploymentId ?? data.id);
      success(`Deployment created: ${deploymentId}`);
      info("Status", String(data.status));
    }
  });

  if (!deploymentId) {
    error("Deployment creation failed. Aborting demo.");
    rl.close();
    process.exit(1);
  }

  // Step 6: Check status
  await step(6, "Check Deployment Status", "Checks deployment status, replicas, and domain information.", async () => {
    await callAndShow("deploy_status", { deploymentId });
  });

  // Step 7: Scale
  await step(7, "Scaling", "Scales the number of replicas to 3.", async () => {
    const data = await callAndShow("deploy_scale", {
      deploymentId,
      replicas: 3,
    }) as Record<string, unknown> | null;
    if (data) {
      success(`Replica count: ${data.replicas}`);
    }
  });

  // Step 8: Update env
  await step(8, "Update Environment Variables", "Adds or modifies environment variables for the deployment.", async () => {
    await callAndShow("deploy_update_env", {
      deploymentId,
      env: { DEMO_KEY: "hello-a2a", NODE_ENV: "production" },
      merge: true,
    });
    success("Environment variables updated");
  });

  // Step 9: Diagnose
  await step(9, "Deployment Diagnostics", "Diagnoses the deployment status and identifies potential issues.", async () => {
    await callAndShow("deploy_diagnose", { deploymentId });
  });

  // Step 10: Events
  await step(10, "K8s Events", "Checks Kubernetes events related to the deployment.", async () => {
    await callAndShow("deploy_events", { deploymentId });
  });

  // Step 11: Stop and restart
  await step(11, "Stop & Restart Deployment", "Stops the deployment and then restarts it. Sets replicas=0, then restores.", async () => {
    subheader("Stop");
    await callAndShow("deploy_stop", { deploymentId });
    console.log();
    await ask("  Press Enter to restart...");
    subheader("Restart");
    await callAndShow("deploy_restart", { deploymentId });
    success("Deployment restarted");
  });

  // Step 12: List deployments
  await step(12, "List Deployments", "Lists all deployments in the namespace.", async () => {
    await callAndShow("deploy_list", { namespaceId });
  });

  // Step 13: Cleanup
  await step(13, "Cleanup", "Cleans up resources created during the demo.", async () => {
    const doCleanup = await ask("  Delete resources? (Y/n)");
    if (doCleanup.toLowerCase() !== "n") {
      subheader("Deleting deployment");
      await callAndShow("deploy_delete", { deploymentId });
      subheader("Deleting namespace");
      await callAndShow("namespace_delete", { namespaceId });
      success("Cleanup complete");
    } else {
      info("Skipped", "Resources have been preserved.");
    }
  });

  // Step 14: Final balance
  await step(14, "Final Balance Check", "Checks how the credit balance changed after the demo.", async () => {
    const data = await callAndShow("credits_balance") as Record<string, unknown> | null;
    if (data) {
      const finalBalance = String(data.balance);
      info("Starting balance", `$${balance}`);
      info("Current balance", `$${finalBalance}`);
      const diff = parseFloat(balance) - parseFloat(finalBalance);
      if (diff > 0) {
        info("Amount used", `$${diff.toFixed(8)}`);
      }
    }
  });

  header("Demo Complete!");
  console.log(chalk.white.bold("  A2A protocol hands-on walkthrough completed."));
  console.log();
  explain("What you learned:");
  explain("• A2A protocol structure based on JSON-RPC 2.0");
  explain("• Authentication via x402 payment protocol");
  explain("• Full lifecycle: namespace → deployment → management");
  explain("• Management operations: scaling, env vars, diagnostics, etc.");
  console.log();
  explain("Further exploration:");
  explain("• pnpm demo — Interactive menu mode");
  explain("• pnpm a2a <operation> [params] — Single command execution");
  console.log();

  rl.close();
  process.exit(0);
}

main().catch((err) => {
  console.error("Demo failed:", err);
  rl.close();
  process.exit(1);
});
