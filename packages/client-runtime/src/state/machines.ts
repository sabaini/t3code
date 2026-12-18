import {
  type EnvironmentId,
  type MachineState,
  type MachineView,
  WS_METHODS,
} from "@t3tools/contracts";
import { mSource, msg, part, plural, type Msg } from "gt-i18n";
import type { M } from "gt-i18n";
import * as Effect from "effect/Effect";
import { Atom, type AtomRegistry } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

export function createMachineEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  const hosts = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "environment-data:machines:hosts",
    tag: WS_METHODS.machinesInspectHosts,
  });
  // Connecting, disconnecting or deleting changes what inspecting the servers shows.
  const refreshHosts = (
    target: { readonly environmentId: EnvironmentId },
    registry: AtomRegistry.AtomRegistry,
  ) =>
    Effect.sync(() => registry.refresh(hosts({ environmentId: target.environmentId, input: {} })));
  return {
    project: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:machines:project",
      tag: WS_METHODS.machinesSubscribeProject,
    }),
    hosts,
    release: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:machines:release",
      tag: WS_METHODS.machinesRelease,
    }),
    connectHost: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:machines:connect-host",
      tag: WS_METHODS.machinesConnectHost,
      onSuccess: refreshHosts,
    }),
    disconnectHost: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:machines:disconnect-host",
      tag: WS_METHODS.machinesDisconnectHost,
      onSuccess: refreshHosts,
    }),
    deleteUntracked: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:machines:delete-untracked",
      tag: WS_METHODS.machinesDeleteUntracked,
      onSuccess: refreshHosts,
    }),
  };
}

const MACHINE_STATE_LABELS = {
  creating: msg({ context: "machine state" })`Creating`,
  starting: msg({ context: "machine state" })`Starting`,
  ready: msg({ context: "machine state" })`Running`,
  stopped: msg({ context: "machine state" })`Stopped`,
  releasing: msg({ context: "machine state" })`Releasing`,
  failed: msg({ context: "machine state" })`Failed`,
  missing: msg("Gone from its LXD server"),
  disconnected: msg("LXD server not connected"),
} satisfies Record<MachineState, string | Msg>;

export const machineStateLabel = (state: MachineState, resolve: M = mSource) =>
  resolve(MACHINE_STATE_LABELS[state]);

/** Whether the state is a problem the user may need to act on. */
export const machineStateIsProblem = (state: MachineState) =>
  state === "failed" || state === "missing" || state === "disconnected";

/** LXD reports an untracked instance's type as any string; all but VMs read as containers. */
export const machineTypeLabel = (type: string, resolve: M = mSource) =>
  type === "virtual-machine"
    ? resolve(msg("VM"))
    : resolve(msg({ context: "machine type" })`Container`);

export const machineCpusLabel = (cpus: number, resolve: M = mSource) =>
  resolve(msg`${plural({ cpus }, { one: part`${{ cpus }} CPU`, other: part`${{ cpus }} CPUs` })}`);

export const machineMemoryLabel = (memoryGiB: number, resolve: M = mSource) =>
  resolve(msg`${{ memoryGiB }} GiB`);

/** Like "VM · 2 CPUs · 4 GiB · 2 disks". */
export function machineSpecLabel(machine: MachineView, resolve: M = mSource): string {
  const disks = machine.diskSizesGiB.length;
  return [
    machineTypeLabel(machine.type, resolve),
    machineCpusLabel(machine.cpus, resolve),
    machineMemoryLabel(machine.memoryGiB, resolve),
    ...(disks === 0
      ? []
      : [
          resolve(
            msg`${plural({ disks }, { one: part`${{ disks }} disk`, other: part`${{ disks }} disks` })}`,
          ),
        ]),
  ].join(" · ");
}

/** Like "Deleted in 23h", from the machine's `expiresAt`. */
export function machineDeletionLabel(expiresAt: string, now: number, resolve: M = mSource): string {
  const minutes = Math.floor((Date.parse(expiresAt) - now) / 60_000);
  if (Number.isNaN(minutes)) return "";
  if (minutes < 1) return resolve(msg("Deleted soon"));
  if (minutes < 60) return resolve(msg`Deleted in ${{ minutes }}m`);
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return resolve(msg`Deleted in ${{ hours }}h`);
  const days = Math.floor(hours / 24);
  return resolve(msg`Deleted in ${{ days }}d`);
}
