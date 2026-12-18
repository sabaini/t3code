import {
  type MachineHostInspection,
  type MachineHostsInspection,
  MachineImage,
  MachineProfile,
  MachineProfileName,
  type MachineType,
} from "@t3tools/contracts";
import { machineCpusLabel, machineTypeLabel } from "@t3tools/client-runtime/state/machines";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { mSource, msg, part, plural } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";

export interface MachineProfileDraft {
  readonly name: string;
  readonly type: MachineType;
  readonly image: string;
  readonly cpus: string;
  readonly memoryGiB: string;
  /** Sizes in GiB, separated by commas. */
  readonly disks: string;
  readonly lifetimeHours: string;
  /** LXD profile names, separated by commas. */
  readonly lxdProfiles: string;
}

export const NEW_MACHINE_PROFILE_DRAFT: MachineProfileDraft = {
  name: "",
  type: "virtual-machine",
  image: "ubuntu:24.04",
  cpus: "2",
  memoryGiB: "2",
  disks: "",
  lifetimeHours: "24",
  lxdProfiles: "default",
};

export const machineProfileDraft = (profile: MachineProfile): MachineProfileDraft => ({
  name: profile.name,
  type: profile.type,
  image: profile.image,
  cpus: String(profile.cpus),
  memoryGiB: String(profile.memoryGiB),
  disks: profile.diskSizesGiB.join(", "),
  lifetimeHours: String(profile.lifetimeHours),
  lxdProfiles: profile.lxdProfiles.join(", "),
});

const isProfileName = Schema.is(MachineProfileName);
const isImage = Schema.is(MachineImage);
const decodeProfile = Schema.decodeUnknownOption(MachineProfile);
const list = (value: string) =>
  value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

/** The profile a draft describes, or what to fix, in words for the form. */
export function parseMachineProfileDraft(
  draft: MachineProfileDraft,
  otherNames: ReadonlyArray<string>,
  resolve: MessageResolver = mSource,
): { readonly profile: MachineProfile } | { readonly error: string } {
  const name = draft.name.trim();
  if (!isProfileName(name)) {
    return {
      error: resolve(
        msg("Name the profile with lowercase letters, digits and hyphens, starting with a letter."),
      ),
    };
  }
  if (otherNames.includes(name)) {
    return { error: resolve(msg`There's a profile called ${{ name }} already.`) };
  }
  const image = draft.image.trim();
  if (!isImage(image)) {
    return {
      error: resolve(
        msg(
          "Use an image from ubuntu: or ubuntu-daily:, like ubuntu:24.04, or the alias of an image on the LXD server.",
        ),
      ),
    };
  }
  const disks = list(draft.disks).map(Number);
  if (disks.some((size) => !Number.isInteger(size) || size < 1)) {
    return { error: resolve(msg("List extra disks as sizes in GiB, like 20, 20.")) };
  }
  if (draft.type === "container" && disks.length > 0) {
    return { error: resolve(msg("Only virtual machines can have extra disks.")) };
  }
  const lxdProfiles = list(draft.lxdProfiles);
  const decoded = decodeProfile({
    name,
    type: draft.type,
    image,
    cpus: Number(draft.cpus),
    memoryGiB: Number(draft.memoryGiB),
    diskSizesGiB: disks,
    lifetimeHours: Number(draft.lifetimeHours),
    lxdProfiles: lxdProfiles.length > 0 ? lxdProfiles : ["default"],
  });
  return Option.match(decoded, {
    onNone: () => ({
      error: resolve(
        msg(
          "Use 1 to 128 CPUs, 1 to 1024 GiB of memory, at most 16 extra disks, and a lifetime of 1 to 720 hours.",
        ),
      ),
    }),
    onSome: (profile) => ({ profile }),
  });
}

/** Like "VM · ubuntu:24.04 · 2 CPUs · 4 GiB · 2 disks · 24h". */
export function machineProfileSummary(
  profile: MachineProfile,
  resolve: MessageResolver = mSource,
): string {
  const disks = profile.diskSizesGiB.length;
  const hours = profile.lifetimeHours;
  return [
    machineTypeLabel(profile.type, resolve),
    profile.image,
    machineCpusLabel(profile.cpus, resolve),
    resolve(msg`${{ memoryGiB: profile.memoryGiB }} GiB`),
    ...(disks === 0
      ? []
      : [
          resolve(
            msg`${plural(
              { disks },
              { one: part`${{ disks }} extra disk`, other: part`${{ disks }} extra disks` },
            )}`,
          ),
        ]),
    resolve(msg`deleted after ${{ hours }}h`),
  ].join(" · ");
}

/** The commands that fix a project LXD refuses to make machines in. */
export function machineProjectFixCommands(
  project: string,
  status: { readonly missing: ReadonlyArray<string>; readonly unsafe: ReadonlyArray<string> },
): ReadonlyArray<string> {
  return [
    ...(status.missing.length === 0
      ? []
      : [`lxc project set ${project} ${status.missing.join(" ")}`]),
    ...status.unsafe.map((key) => `lxc project unset ${project} ${key}`),
  ];
}

/** Whether a server's last check says it can't make new machines. */
export function machineHostNeedsAttention(inspection: MachineHostInspection | undefined): boolean {
  if (inspection === undefined) return false;
  if (inspection.error !== undefined) return true;
  const status = inspection.status;
  return (
    status !== undefined &&
    (!status.versionSupported || status.missing.length > 0 || status.unsafe.length > 0)
  );
}

/** What an environment's summary line warns about, or null when its servers are fine. */
export function machineHostsAttention(
  inspection: MachineHostsInspection,
  resolve: MessageResolver = mSource,
): string | null {
  const failing = inspection.hosts.filter(machineHostNeedsAttention).length;
  const untracked = inspection.untracked.length;
  const notes = [
    ...(failing === 0
      ? []
      : [
          resolve(
            msg`${plural(
              { failing },
              { "=1": "Needs attention", other: part`${{ failing }} need attention` },
            )}`,
          ),
        ]),
    ...(untracked === 0
      ? []
      : [
          resolve(
            msg`${plural(
              { untracked },
              {
                one: part`${{ untracked }} machine without a project`,
                other: part`${{ untracked }} machines without a project`,
              },
            )}`,
          ),
        ]),
  ];
  return notes.length === 0 ? null : notes.join(" · ");
}

/** Like "LXD 6.10 · VMs and containers". */
export function machineHostSummary(
  status: {
    readonly version: string;
    readonly instanceTypes: ReadonlyArray<string>;
  },
  resolve: MessageResolver = mSource,
): string {
  const vms = status.instanceTypes.includes("virtual-machine");
  const containers = status.instanceTypes.includes("container");
  const kinds =
    vms && containers
      ? resolve(msg("VMs and containers"))
      : containers
        ? resolve(msg("containers only, no /dev/kvm"))
        : vms
          ? resolve(msg("VMs only"))
          : resolve(msg("no instance types"));
  return `LXD ${status.version} · ${kinds}`;
}

export const MACHINE_HOST_SETUP_COMMAND =
  "curl -fsSL https://raw.githubusercontent.com/sabaini/t3code/main/scripts/machines/setup-lxd-host.sh | sudo bash";

export const MACHINE_HOST_EXISTING_LXD_COMMANDS = [
  "lxc project create t3-machines \\",
  "  -c features.images=true -c features.profiles=true -c features.networks=true \\",
  "  -c restricted=true -c restricted.snapshots=allow \\",
  "  -c restricted.networks.uplinks=UPLINK",
  "lxc profile device add default root disk path=/ pool=local --project t3-machines",
  "lxc config trust add --name t3-machines --restricted --projects t3-machines",
].join("\n");
