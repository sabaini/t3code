// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date, effecttsgo/global-date-in-effect, effecttsgo/global-console, effecttsgo/global-console-in-effect -- Manual verifier: prints timings and raw ssh output for a person watching it.
/**
 * Manual smoke test against a real LXD server; never runs in CI.
 *   lxc config trust add --name t3-smoke --restricted --projects <project> --quiet > token
 *   node scripts/machines-lxd-smoke.ts token
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { EnvironmentId, MachineProfile, ProjectId, ThreadId } from "@t3tools/contracts";
import * as MachineHosts from "@t3tools/machines/MachineHosts";
import * as MachineLeaseStore from "@t3tools/machines/MachineLeaseStore";
import * as MachineService from "@t3tools/machines/MachineService";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import * as ServerConfig from "../src/config.ts";
import * as ServerEnvironment from "../src/environment/ServerEnvironment.ts";
import * as ServerMachinePlatform from "../src/machines/ServerMachinePlatform.ts";
import * as ProcessRunner from "../src/processRunner.ts";
import * as Settings from "../src/serverSettings.ts";

const tokenFile = process.argv[2];
if (tokenFile === undefined) {
  console.error("Usage: node scripts/machines-lxd-smoke.ts <trust-token-file>");
  process.exit(2);
}

const PROJECT = ProjectId.make(`smoke-${Date.now()}`);
const OTHER_PROJECT = ProjectId.make(`smoke-other-${Date.now()}`);
const THREAD = ThreadId.make("smoke-thread");
const OTHER_THREAD = ThreadId.make("smoke-other-thread");
const decodeProfile = Schema.decodeSync(MachineProfile);
const profiles = [
  decodeProfile({ name: "box", image: "ubuntu:24.04", type: "container", cpus: 1, memoryGiB: 1 }),
  decodeProfile({
    name: "vm",
    image: "ubuntu:24.04",
    type: "virtual-machine",
    cpus: 2,
    memoryGiB: 2,
    diskSizesGiB: [3],
  }),
];

/** Async: the relay that ssh's proxy reaches runs in this process. */
const ssh = (configPath: string, name: string, command: string) =>
  Effect.promise(
    () =>
      new Promise<string>((resolve, reject) => {
        NodeChildProcess.execFile(
          "ssh",
          ["-F", configPath, name, command],
          { encoding: "utf8", timeout: 120_000 },
          (error, stdout, stderr) => {
            console.log(`$ ssh ${name} ${JSON.stringify(command)} -> ${error?.code ?? 0}`);
            console.log((stdout + stderr).trim().replace(/^/gm, "  "));
            if (error) reject(new Error(`ssh to ${name} failed`));
            else resolve(stdout);
          },
        );
      }),
  );

const program = Effect.gen(function* () {
  const hosts = yield* MachineHosts.MachineHosts;
  const machines = yield* MachineService.MachineService;
  const host = yield* hosts.connect({
    trustToken: NodeFS.readFileSync(tokenFile, "utf8"),
    label: "smoke",
  });
  console.log(`Connected ${host.label} (${host.address}, project ${host.project}) as ${host.id}`);
  console.log(yield* hosts.status(host.id));
  try {
    const started = Date.now();
    const box = yield* machines.acquire({
      projectId: PROJECT,
      threadId: THREAD,
      profile: "box",
      waitFor: "10 minutes",
    });
    console.log(
      `box: ${box.state} after ${Math.round((Date.now() - started) / 1000)}s`,
      box.error ?? "",
    );
    const configPath = machines.sshConfigPath(PROJECT);
    yield* ssh(configPath, box.name, "hostname; uname -r; ip -4 -br addr show eth0");
    // The sandbox: the public internet is reachable, the LAN and the LXD host aren't.
    const internet = yield* ssh(
      configPath,
      box.name,
      "curl -sS -o /dev/null -w '%{http_code}' --max-time 10 https://cloud-images.ubuntu.com/",
    );
    if (internet.trim() !== "200") throw new Error("The public internet isn't reachable");
    const lanHost = host.address.replace(/:\d+$/, "");
    const lan = yield* ssh(
      configPath,
      box.name,
      `curl -sS -o /dev/null --max-time 5 https://${lanHost}:8443/ && echo reached || echo blocked`,
    );
    if (!lan.includes("blocked")) throw new Error("A machine reached the LAN");

    const vmStarted = Date.now();
    // Another thread of the project gets a machine on the same network.
    const vm = yield* machines.acquire({
      projectId: PROJECT,
      threadId: OTHER_THREAD,
      profile: "vm",
      waitFor: "10 minutes",
    });
    console.log(
      `vm: ${vm.state} after ${Math.round((Date.now() - vmStarted) / 1000)}s`,
      vm.error ?? "",
    );
    const disks = yield* ssh(configPath, vm.name, "lsblk -dno NAME,SIZE,TYPE");
    if (!/3G/.test(disks)) throw new Error("The VM's extra disk is missing");
    // Machines of one project reach each other by DNS name.
    yield* ssh(configPath, vm.name, `ping -c1 -W5 ${box.dnsName} | head -2`);

    // Another project's machine can't reach them.
    const other = yield* machines.acquire({
      projectId: OTHER_PROJECT,
      threadId: THREAD,
      profile: "box",
      waitFor: "10 minutes",
    });
    const boxAddress = (yield* machines.list(PROJECT)).find((machine) => machine.name === box.name)
      ?.addresses[0];
    const crossed = yield* ssh(
      machines.sshConfigPath(OTHER_PROJECT),
      other.name,
      `ping -c1 -W3 ${boxAddress} >/dev/null && echo reached || echo blocked`,
    );
    if (!crossed.includes("blocked")) throw new Error("A machine reached another project's");

    // ssh starts a stopped machine again.
    const [entry] = yield* hosts.connected;
    yield* entry!.lxd.setInstanceState(vm.dnsName.replace(/\.lxd$/, ""), "stop");
    console.log(
      (yield* machines.list(PROJECT)).map((machine) => `${machine.name}: ${machine.state}`),
    );
    const wakeStarted = Date.now();
    yield* ssh(configPath, vm.name, "uptime");
    console.log(`vm woke for ssh in ${Math.round((Date.now() - wakeStarted) / 1000)}s`);
    console.log(
      (yield* machines.list(PROJECT)).map((machine) => `${machine.name}: ${machine.state}`),
    );
  } finally {
    for (const projectId of [PROJECT, OTHER_PROJECT]) {
      for (const machine of yield* machines.list(projectId).pipe(Effect.orElseSucceed(() => []))) {
        yield* machines.release({ projectId, name: machine.name });
        console.log(`released ${machine.name}`);
      }
    }
    console.log(yield* hosts.disconnect(host.id));
  }
});

// No sweep runs here, so the platform never asks whether the smoke projects exist.
const layer = MachineService.layer.pipe(
  Layer.provideMerge(MachineHosts.layer),
  Layer.provide(Layer.mergeAll(MachineLeaseStore.layer, ServerMachinePlatform.layer)),
  Layer.provide(
    Layer.mergeAll(
      NodeSqliteClient.layer({ filename: ":memory:" }),
      Layer.succeed(
        ServerEnvironment.ServerEnvironment,
        ServerEnvironment.ServerEnvironment.of({
          getEnvironmentId: Effect.succeed(EnvironmentId.make("smoke")),
          getDescriptor: Effect.die("unused"),
        }),
      ),
    ),
  ),
  Layer.provideMerge(Settings.ServerSettingsService.layerTest({ machineProfiles: profiles })),
  Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-machines-smoke-" })),
  Layer.provide(ProcessRunner.layer),
  Layer.provideMerge(NodeServices.layer),
);

await Effect.runPromise(
  program.pipe(
    Effect.provide(layer),
    // ssh's ProxyCommand runs the server's entrypoint, not this script.
    Effect.provideService(HostProcess.Arguments, [
      process.execPath,
      NodePath.resolve(import.meta.dirname, "../src/bin.ts"),
    ]),
    Effect.scoped,
  ),
);
