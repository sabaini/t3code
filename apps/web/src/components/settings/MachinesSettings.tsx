import {
  AuthSettingsWriteScope,
  DEFAULT_SERVER_SETTINGS,
  type EnvironmentId,
  type MachineHostConfig,
  type MachineHostInspection,
  type MachineProfile,
  type UntrackedMachine,
} from "@t3tools/contracts";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { machineTypeLabel } from "@t3tools/client-runtime/state/machines";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { CheckIcon, CopyIcon, MoreVertical, PlusIcon, TriangleAlertIcon } from "lucide-react";
import { type ChangeEvent, useState } from "react";

import type { MessageResolver } from "~/i18n/messages";

import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { machineEnvironment } from "~/state/machines";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";
import {
  machineHostNeedsAttention,
  machineHostsAttention,
  machineHostSummary,
  machineProfileDraft,
  type MachineProfileDraft,
  machineProfileSummary,
  machineProjectFixCommands,
  MACHINE_HOST_EXISTING_LXD_COMMANDS,
  MACHINE_HOST_SETUP_COMMAND,
  NEW_MACHINE_PROFILE_DRAFT,
  parseMachineProfileDraft,
} from "./machineSettings.logic";
import { ScopedSwitch } from "./ScopedSwitch";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingResetButton, SettingsRow, SettingsSection } from "./settingsLayout";
import { settingsScopeEnvironmentLabel } from "./settingsScopeAxis";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const errorMessage = (error: unknown, m: MessageResolver) =>
  thrownErrorMessage(error, m) ?? m(msg("An unexpected error occurred."));

export function MachinesSettings() {
  const gt = useGT();
  return (
    <SettingsSection id="machines" title={gt`Machines`}>
      <AgentMachineAccessSetting />
      <MachineProfilesSetting />
      <MachineHostsSetting />
    </SettingsSection>
  );
}

function AgentMachineAccessSetting() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const { scope } = useSettingsScope();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const projectScope = scope.kind === "project" || scope.kind === "checkout";
  return (
    <SettingsRow
      {...searchableSetting("agent-machine-access")}
      serverScoped
      settingKeys={["enableAgentMachineAccess"]}
      description={
        projectScope
          ? gt`Let agents in this project create test machines from its machine profiles. Applies when the agent session next starts.`
          : gt`Let agents create test machines from the machine profiles below. Off unless a project turns it on.`
      }
      resetAction={
        settings.enableAgentMachineAccess !== DEFAULT_SERVER_SETTINGS.enableAgentMachineAccess ? (
          <SettingResetButton
            ariaLabel={gt`Reset agent machine access to default`}
            onClick={() =>
              updateSettings({
                enableAgentMachineAccess: DEFAULT_SERVER_SETTINGS.enableAgentMachineAccess,
              })
            }
          />
        ) : null
      }
      control={
        <ScopedSwitch
          settingKeys={["enableAgentMachineAccess"]}
          aria-label={gt`Agent machine access`}
          checked={settings.enableAgentMachineAccess}
          onCheckedChange={(enabled) => updateSettings({ enableAgentMachineAccess: enabled })}
        />
      }
    />
  );
}

function MachineProfilesSetting() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const profiles = useScopedSettings((settings) => settings.machineProfiles);
  const updateSettings = useUpdateScopedSettings();
  const [editing, setEditing] = useState<{ readonly original: MachineProfile | null } | null>(null);
  const save = (next: ReadonlyArray<MachineProfile>) => updateSettings({ machineProfiles: next });
  return (
    <SettingsRow
      {...searchableSetting("machine-profiles")}
      serverScoped
      settingKeys={["machineProfiles"]}
      description={gt`The kinds of machines agents may create. Machines keep what they were created with.`}
      control={
        <Button size="sm" variant="outline" onClick={() => setEditing({ original: null })}>
          <PlusIcon className="size-3.5" />
          <T>Add profile</T>
        </Button>
      }
    >
      <div className="pt-1 pb-2">
        {profiles.length === 0 ? (
          <p className="py-2 text-sm text-muted-foreground">
            <T>No machine profiles.</T>
          </p>
        ) : null}
        {profiles.map((profile) => (
          <div
            key={profile.name}
            className="flex items-center gap-2 border-t border-border/50 py-2.5"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{profile.name}</p>
              <p className="truncate text-xs text-muted-foreground">
                {machineProfileSummary(profile, m)}
              </p>
            </div>
            <Menu>
              <MenuTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost-muted"
                    aria-label={gt`${{ name: profile.name }} options`}
                  />
                }
              >
                <MoreVertical />
              </MenuTrigger>
              <MenuPopup align="end">
                <MenuItem onClick={() => setEditing({ original: profile })}>
                  <T>Edit</T>
                </MenuItem>
                <MenuItem
                  variant="destructive"
                  onClick={() => save(profiles.filter((entry) => entry.name !== profile.name))}
                >
                  <T>Remove</T>
                </MenuItem>
              </MenuPopup>
            </Menu>
          </div>
        ))}
        {editing ? (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) setEditing(null);
            }}
          >
            {/* The form owns the draft so a keystroke re-renders it, not the dialog chrome. */}
            <DialogPopup>
              <MachineProfileForm
                original={editing.original}
                otherNames={profiles
                  .map((profile) => profile.name)
                  .filter((name) => name !== editing.original?.name)}
                onSave={(profile) => {
                  save(
                    editing.original === null
                      ? [...profiles, profile]
                      : profiles.map((entry) =>
                          entry.name === editing.original?.name ? profile : entry,
                        ),
                  );
                  setEditing(null);
                }}
              />
            </DialogPopup>
          </Dialog>
        ) : null}
      </div>
    </SettingsRow>
  );
}

function MachineProfileForm({
  original,
  otherNames,
  onSave,
}: {
  original: MachineProfile | null;
  otherNames: ReadonlyArray<string>;
  onSave: (profile: MachineProfile) => void;
}) {
  const [draft, setDraft] = useState(
    original === null ? NEW_MACHINE_PROFILE_DRAFT : machineProfileDraft(original),
  );
  const gt = useGT();
  const m = useMessages();
  const [submitted, setSubmitted] = useState(false);
  const parsed = parseMachineProfileDraft(draft, otherNames, m);
  const field = (key: keyof MachineProfileDraft) => (event: ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    setDraft((current) => ({ ...current, [key]: value }));
  };
  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if ("profile" in parsed) onSave(parsed.profile);
        else setSubmitted(true);
      }}
    >
      <DialogHeader>
        <DialogTitle>
          {original === null ? gt`Add machine profile` : gt`Edit ${{ name: original.name }}`}
        </DialogTitle>
        <DialogDescription>
          <T>Agents ask for a profile by name, and machines are named after it: node-1, node-2.</T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <label className="block space-y-1.5">
            <span>
              <T>Name</T>
            </span>
            <Input autoFocus value={draft.name} onChange={field("name")} placeholder="node" />
          </label>
          <label className="block space-y-1.5">
            <span>
              <T context="machine type">Type</T>
            </span>
            <Select
              value={draft.type}
              onValueChange={(type) => {
                if (type !== "virtual-machine" && type !== "container") return;
                // Containers can't have extra disks.
                setDraft((current) => ({
                  ...current,
                  type,
                  ...(type === "container" ? { disks: "" } : {}),
                }));
              }}
            >
              <SelectTrigger aria-label={gt({ context: "machine type" })`Type`}>
                <SelectValue>
                  {draft.type === "virtual-machine"
                    ? gt`Virtual machine`
                    : gt({ context: "machine type" })`Container`}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="virtual-machine">
                  <T>Virtual machine</T>
                </SelectItem>
                <SelectItem value="container">
                  <T context="machine type">Container</T>
                </SelectItem>
              </SelectPopup>
            </Select>
          </label>
          <label className="col-span-2 block space-y-1.5">
            <span>
              <T context="machine image">Image</T>
            </span>
            <Input value={draft.image} onChange={field("image")} placeholder="ubuntu:24.04" />
          </label>
          <label className="block space-y-1.5">
            <span>
              <T>CPUs</T>
            </span>
            <Input type="number" min={1} max={128} value={draft.cpus} onChange={field("cpus")} />
          </label>
          <label className="block space-y-1.5">
            <span>
              <T>Memory (GiB)</T>
            </span>
            <Input
              type="number"
              min={1}
              max={1024}
              value={draft.memoryGiB}
              onChange={field("memoryGiB")}
            />
          </label>
          {draft.type === "virtual-machine" ? (
            <label className="col-span-2 block space-y-1.5">
              <span>
                <T>Extra disks (GiB)</T>
              </span>
              <Input
                value={draft.disks}
                onChange={field("disks")}
                placeholder={gt`None, or 20, 20`}
              />
            </label>
          ) : null}
          <label className="block space-y-1.5">
            <span>
              <T>Delete after (hours)</T>
            </span>
            <Input
              type="number"
              min={1}
              max={720}
              value={draft.lifetimeHours}
              onChange={field("lifetimeHours")}
            />
          </label>
          <label className="block space-y-1.5">
            <span>
              <T>LXD profiles</T>
            </span>
            <Input
              value={draft.lxdProfiles}
              onChange={field("lxdProfiles")}
              placeholder="default"
            />
          </label>
        </div>
        {submitted && "error" in parsed ? (
          <p role="alert" className="text-sm text-destructive">
            {parsed.error}
          </p>
        ) : null}
      </DialogPanel>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>
          <T>Cancel</T>
        </DialogClose>
        <Button type="submit">
          <T>Save</T>
        </Button>
      </DialogFooter>
    </form>
  );
}

function MachineHostsSetting() {
  const { environments } = useSettingsScope();
  return environments.length > 1 ? <MachineHostsSummary /> : <EnvironmentMachineHosts />;
}

/** One line per environment: each connects its own servers, so none is picked for you. */
function MachineHostsSummary() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const { scope, environments } = useSettingsScope();
  const [connecting, setConnecting] = useState<{
    readonly environmentId: EnvironmentId;
    readonly label: string;
  } | null>(null);
  return (
    <SettingsRow
      {...searchableSetting("machine-hosts")}
      serverScoped
      settingKeys={["machineHosts"]}
      description={gt`Machines run on LXD servers of yours, in a project T3 Code can't leave. Each environment connects its own.`}
    >
      <div className="pt-1 pb-2">
        {environments.map((environment) => (
          <MachineHostsSummaryLine
            key={environment.environmentId}
            environment={environment}
            label={settingsScopeEnvironmentLabel(environment, environments)}
            projectScope={scope.kind === "project" || scope.kind === "checkout"}
            onConnect={setConnecting}
          />
        ))}
        {connecting ? (
          <ConnectMachineHostDialog
            environmentId={connecting.environmentId}
            environmentLabel={connecting.label}
            onClose={() => setConnecting(null)}
          />
        ) : null}
      </div>
    </SettingsRow>
  );
}

function MachineHostsSummaryLine({
  environment,
  label,
  projectScope,
  onConnect,
}: {
  environment: ReturnType<typeof useSettingsScope>["environments"][number];
  label: string;
  projectScope: boolean;
  onConnect: (target: { readonly environmentId: EnvironmentId; readonly label: string }) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { selectScope } = useSettingsScope();
  const environmentId =
    environment.connection.phase === "connected" && environment.serverConfig
      ? environment.environmentId
      : null;
  const hosts = environment.serverConfig?.settings.machineHosts ?? [];
  const canConfigure = useEnvironmentScope(environmentId, AuthSettingsWriteScope) && !projectScope;
  const inspection = useEnvironmentQuery(
    environmentId !== null && hosts.length > 0
      ? machineEnvironment.hosts({ environmentId, input: {} })
      : null,
  );
  const attention =
    inspection.error ?? (inspection.data ? machineHostsAttention(inspection.data, m) : null);
  return (
    <div className="flex items-center gap-3 border-t border-border/50 py-2">
      <p className="w-52 shrink-0 truncate text-sm font-medium">{label}</p>
      <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
        <p className="truncate text-muted-foreground">
          {environmentId === null
            ? gt`Not connected`
            : hosts.length === 0
              ? gt`No LXD server`
              : hosts.map((host) => `${host.label} · ${host.project}`).join(", ")}
        </p>
        {attention !== null ? (
          <p className="flex min-w-0 items-center gap-1 text-warning">
            <TriangleAlertIcon aria-hidden className="size-3.5 shrink-0" />
            <span className="truncate">{attention}</span>
          </p>
        ) : null}
      </div>
      {environmentId === null ? null : hosts.length === 0 ? (
        <Button
          size="sm"
          variant="outline"
          disabled={!canConfigure}
          onClick={() => onConnect({ environmentId, label })}
        >
          <PlusIcon className="size-3.5" />
          <T>Connect server</T>
        </Button>
      ) : (
        // Servers belong to the environment, so managing them leaves any selected project.
        <Button size="sm" variant="ghost" onClick={() => selectScope({ machine: environmentId })}>
          <T>Manage</T>
        </Button>
      )}
    </div>
  );
}

function EnvironmentMachineHosts() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const { scope, environment } = useSettingsScope();
  const environmentId =
    environment?.connection.phase === "connected" && environment.serverConfig
      ? environment.environmentId
      : null;
  const hosts = environment?.serverConfig?.settings.machineHosts ?? [];
  // Servers belong to the environment, so a selected project can't change them.
  const canConfigure =
    useEnvironmentScope(environmentId, AuthSettingsWriteScope) &&
    scope.kind !== "project" &&
    scope.kind !== "checkout";
  const inspection = useEnvironmentQuery(
    environmentId !== null && hosts.length > 0
      ? machineEnvironment.hosts({ environmentId, input: {} })
      : null,
  );
  const [connecting, setConnecting] = useState(false);
  const untracked = inspection.data?.untracked ?? [];
  return (
    <SettingsRow
      {...searchableSetting("machine-hosts")}
      serverScoped
      settingKeys={["machineHosts"]}
      description={gt`Machines run on LXD servers of yours, in a project T3 Code can't leave.`}
      control={
        <>
          {hosts.length > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={inspection.isPending}
              onClick={inspection.refresh}
            >
              {inspection.isPending
                ? gt`Checking…`
                : gt({ context: "verb, check the servers" })`Check`}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            disabled={environmentId === null || !canConfigure}
            onClick={() => setConnecting(true)}
          >
            <PlusIcon className="size-3.5" />
            <T>Connect server</T>
          </Button>
        </>
      }
    >
      <div className="pt-1 pb-2">
        {environmentId === null ? (
          <p className="py-2 text-sm text-muted-foreground">
            <T>Connect the selected environment to manage its LXD servers.</T>
          </p>
        ) : (
          <>
            {hosts.length === 0 ? (
              <p className="py-2 text-sm text-muted-foreground">
                <T>No LXD servers.</T>
              </p>
            ) : null}
            {hosts.map((host) => (
              <MachineHostRow
                key={host.id}
                environmentId={environmentId}
                host={host}
                inspection={inspection.data?.hosts.find((entry) => entry.hostId === host.id)}
                canConfigure={canConfigure}
              />
            ))}
            {inspection.error ? (
              <p role="alert" className="py-2 text-xs text-destructive">
                {inspection.error}
              </p>
            ) : null}
            {untracked.length > 0 ? (
              <UntrackedMachines
                environmentId={environmentId}
                hosts={hosts}
                machines={untracked}
                canConfigure={canConfigure}
              />
            ) : null}
            {connecting ? (
              <ConnectMachineHostDialog
                environmentId={environmentId}
                environmentLabel={environment?.label}
                onClose={() => setConnecting(false)}
              />
            ) : null}
          </>
        )}
      </div>
    </SettingsRow>
  );
}

function MachineHostRow({
  environmentId,
  host,
  inspection,
  canConfigure,
}: {
  environmentId: EnvironmentId;
  host: MachineHostConfig;
  inspection: MachineHostInspection | undefined;
  canConfigure: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const disconnect = useAtomCommand(machineEnvironment.disconnectHost, { reportFailure: false });
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const status = inspection?.status;
  const fixes = status ? machineProjectFixCommands(host.project, status) : [];
  const problem = machineHostNeedsAttention(inspection);
  const run = async () => {
    setBusy(true);
    const result = await disconnect({ environmentId, input: { hostId: host.id } });
    setBusy(false);
    setConfirming(false);
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: gt`Could not disconnect ${{ name: host.label }}`,
        description: errorMessage(squashAtomCommandFailure(result), m),
      });
    } else if (result.value.manualCommand !== undefined) {
      toastManager.add({
        type: "warning",
        title: gt`Remove T3 Code's certificate on ${{ name: host.label }}`,
        description: gt`The server didn't answer. Run this there: ${{ command: result.value.manualCommand }}`,
      });
    }
  };
  return (
    <div className="flex items-start gap-2 border-t border-border/50 py-2.5">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex min-w-0 items-center gap-2">
          <p className="truncate text-sm font-medium">{host.label}</p>
          {problem ? (
            <TriangleAlertIcon aria-label={gt`Needs attention`} className="size-3.5 text-warning" />
          ) : null}
        </div>
        <p className="truncate text-xs text-muted-foreground">
          {gt`${{ address: host.address }} · project ${{ project: host.project }}`}
          {status ? ` · ${machineHostSummary(status, m)}` : null}
        </p>
        {inspection?.error !== undefined ? (
          <p role="status" className="text-xs text-destructive">
            {inspection.error}
          </p>
        ) : null}
        {status !== undefined && !status.versionSupported ? (
          <p role="status" className="text-xs text-warning">
            <T>
              No new machines until the server runs LXD 6.9 or later. On a snap install, run snap
              refresh lxd --channel=6/stable there.
            </T>
          </p>
        ) : null}
        {fixes.length > 0 ? (
          <div role="status" className="space-y-1.5 text-xs text-warning">
            <p>
              {fixes.some((command) => command.includes("=UPLINK"))
                ? gt`No new machines until this project keeps them apart from the rest of the network. Run this on the server, with your OVN uplink network in place of UPLINK:`
                : gt`No new machines until this project keeps them apart from the rest of the network. Run this on the server:`}
            </p>
            <CommandBlock command={fixes.join("\n")} />
          </div>
        ) : null}
      </div>
      <Menu>
        <MenuTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost-muted"
              disabled={!canConfigure || busy}
              aria-label={gt`${{ name: host.label }} options`}
            />
          }
        >
          <MoreVertical />
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuItem variant="destructive" onClick={() => setConfirming(true)}>
            <T>Disconnect</T>
          </MenuItem>
        </MenuPopup>
      </Menu>
      <AlertDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirming(false);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>
                Disconnect <Var>{host.label}</Var>?
              </T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>
                T3 Code forgets this server and removes its certificate there. Machines on it stay,
                and can be used or released again once you connect the same server and project.
              </T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose disabled={busy} render={<Button variant="outline" disabled={busy} />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <Button variant="destructive" disabled={busy} onClick={() => void run()}>
              {busy ? gt`Disconnecting…` : gt`Disconnect`}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}

function UntrackedMachines({
  environmentId,
  hosts,
  machines,
  canConfigure,
}: {
  environmentId: EnvironmentId;
  hosts: ReadonlyArray<MachineHostConfig>;
  machines: ReadonlyArray<UntrackedMachine>;
  canConfigure: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const remove = useAtomCommand(machineEnvironment.deleteUntracked, { reportFailure: false });
  const [pending, setPending] = useState<UntrackedMachine | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (machine: UntrackedMachine) => {
    setBusy(true);
    const result = await remove({
      environmentId,
      input: { hostId: machine.hostId, instance: machine.instance },
    });
    setBusy(false);
    setPending(null);
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: gt`Could not delete ${{ name: machine.instance }}`,
        description: errorMessage(squashAtomCommandFailure(result), m),
      });
    }
  };
  return (
    <div className="space-y-1 border-t border-border/50 pt-2.5">
      <p className="text-sm font-medium">
        <T>Machines without a project</T>
      </p>
      <p className="text-xs text-muted-foreground">
        <T>
          This environment created them but has lost track of their projects, for example after its
          data was reset. They're never deleted automatically.
        </T>
      </p>
      {machines.map((machine) => (
        <div
          key={`${machine.hostId}:${machine.instance}`}
          className="flex items-center gap-2 py-1.5"
        >
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm">{machine.instance}</p>
            <p className="truncate text-xs text-muted-foreground">
              {hosts.find((host) => host.id === machine.hostId)?.label ?? machine.hostId} ·{" "}
              {machineTypeLabel(machine.type, m)} · {machine.status}
            </p>
          </div>
          <Button
            size="sm"
            variant="destructive-outline"
            disabled={!canConfigure || busy}
            onClick={() => setPending(machine)}
          >
            <T>Delete</T>
          </Button>
        </div>
      ))}
      <AlertDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setPending(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>
                Delete <Var>{pending?.instance}</Var>?
              </T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>
                The machine is deleted from its LXD server with its disks. Anything on it is lost.
              </T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose disabled={busy} render={<Button variant="outline" disabled={busy} />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => {
                if (pending) void run(pending);
              }}
            >
              {busy ? gt`Deleting…` : gt`Delete machine`}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}

function ConnectMachineHostDialog({
  environmentId,
  environmentLabel,
  onClose,
}: {
  environmentId: EnvironmentId;
  environmentLabel: string | undefined;
  onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const connect = useAtomCommand(machineEnvironment.connectHost, { reportFailure: false });
  const [token, setToken] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    const result = await connect({
      environmentId,
      input: { trustToken: token.trim(), ...(label.trim() ? { label: label.trim() } : {}) },
    });
    setBusy(false);
    if (result._tag === "Failure") {
      setError(errorMessage(squashAtomCommandFailure(result), m));
      return;
    }
    toastManager.add({ type: "success", title: gt`Connected ${{ name: result.value.label }}` });
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogPopup showCloseButton={!busy}>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (token.trim() && !busy) void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {environmentLabel
                ? gt`Connect an LXD server to ${{ environment: environmentLabel }}`
                : gt`Connect an LXD server`}
            </DialogTitle>
            <DialogDescription>
              <T>
                Paste a trust token for a project on the server. T3 Code's certificate there only
                reaches that project.
              </T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">
                <T>How do I get a trust token?</T>
              </summary>
              <div className="mt-2 space-y-2 text-xs text-muted-foreground">
                <p>
                  <T>
                    On a fresh Ubuntu server, this installs LXD and OVN, makes the project, and
                    prints a token:
                  </T>
                </p>
                <CommandBlock command={MACHINE_HOST_SETUP_COMMAND} />
                <p>
                  <T>
                    On a server with LXD 6.9 or later and OVN, run these, with your OVN uplink
                    network in place of UPLINK and your storage pool in place of local:
                  </T>
                </p>
                <CommandBlock command={MACHINE_HOST_EXISTING_LXD_COMMANDS} />
              </div>
            </details>
            <label className="block space-y-1.5 text-sm">
              <span>
                <T>Trust token</T>
              </span>
              <Textarea
                autoFocus
                required
                rows={3}
                value={token}
                disabled={busy}
                onChange={(event) => setToken(event.target.value)}
                spellCheck={false}
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              <span>
                <T>Name</T>
              </span>
              <Input
                value={label}
                disabled={busy}
                onChange={(event) => setLabel(event.target.value)}
                placeholder={gt`The server's own name`}
              />
            </label>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </DialogPanel>
          <DialogFooter>
            <DialogClose disabled={busy} render={<Button variant="outline" disabled={busy} />}>
              <T>Cancel</T>
            </DialogClose>
            <Button type="submit" disabled={busy || !token.trim()}>
              {busy ? gt`Connecting…` : gt({ context: "verb, connect the server" })`Connect`}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

function CommandBlock({ command }: { command: string }) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  return (
    <div className="flex items-start gap-2 rounded-md bg-muted/50 py-1.5 pr-1.5 pl-2.5">
      <code className="min-w-0 flex-1 whitespace-pre-wrap break-all py-0.5 font-mono text-xs text-foreground">
        {command}
      </code>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost-muted"
        aria-label={gt`Copy command`}
        onClick={() => copyToClipboard(command)}
      >
        {isCopied ? <CheckIcon /> : <CopyIcon />}
      </Button>
    </div>
  );
}
