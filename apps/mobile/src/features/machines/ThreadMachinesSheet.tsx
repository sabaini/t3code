import { useAtomValue } from "@effect/atom-react";
import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import {
  machineDeletionLabel,
  machineSpecLabel,
  machineStateIsProblem,
  machineStateLabel,
} from "@t3tools/client-runtime/state/machines";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, MachineView, ProjectId } from "@t3tools/contracts";
import * as Haptics from "expo-haptics";
import { T, useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import * as Dialog from "../../components/ui/Dialog";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { machineEnvironment, useProjectMachines } from "../../state/machines";
import { useAtomCommand } from "../../state/use-atom-command";

/** Opened from a thread; machines belong to its project. */
type MachinesTarget = { readonly environmentId: EnvironmentId; readonly projectId: ProjectId };

export function ThreadMachinesSheet({ route }: StaticScreenProps<MachinesTarget>) {
  const navigation = useNavigation();
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { environmentId, projectId } = route.params;
  const machines = useProjectMachines(environmentId, projectId);
  const canRelease = useAtomValue(machineEnvironment.release.permissionAtom(environmentId));
  const release = useAtomCommand(machineEnvironment.release, { reportFailure: false });
  const [releasing, setReleasing] = useState<string | null>(null);
  // The sheet is open briefly; deletion times needn't tick while it is.
  const [now] = useState(() => Date.now());

  const confirmRelease = (machine: MachineView) => {
    void Haptics.selectionAsync();
    Dialog.confirm({
      title: gt`Release ${{ name: machine.name }}?`,
      message: gt`The machine is deleted with its disks, and anything on it is lost. If an agent in any of this project's threads is still using it, its commands there fail.`,
      confirmText: gt({ context: "verb, delete the machine" })`Release`,
      destructive: true,
      onConfirm: () => {
        void (async () => {
          setReleasing(machine.name);
          const result = await release({
            environmentId,
            input: { projectId, name: machine.name },
          });
          setReleasing(null);
          if (result._tag === "Failure") {
            const error = squashAtomCommandFailure(result);
            Dialog.alert(
              gt`Could not release ${{ name: machine.name }}`,
              error instanceof Error ? error.message : gt`An unexpected error occurred.`,
            );
          }
        })();
      },
    });
  };

  const content = (
    <ScrollView
      nestedScrollEnabled
      className="flex-1"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="px-5 pb-6"
      contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 8 }}
    >
      {machines.length === 0 ? (
        <Text className="pt-6 text-center text-sm text-foreground-muted">
          <T>This project has no machines.</T>
        </Text>
      ) : (
        machines.map((machine) => (
          <MachineRow
            key={machine.name}
            machine={machine}
            now={now}
            releasing={releasing === machine.name}
            canRelease={canRelease && releasing === null && machine.state !== "releasing"}
            onRelease={() => confirmRelease(machine)}
          />
        ))
      )}
    </ScrollView>
  );
  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <SheetHeader title={gt`Machines`} onClose={() => navigation.goBack()} />
      <ScreenContent>{content}</ScreenContent>
    </View>
  );
}

function MachineRow(props: {
  readonly machine: MachineView;
  readonly now: number;
  readonly releasing: boolean;
  readonly canRelease: boolean;
  readonly onRelease: () => void;
}) {
  const { machine } = props;
  const gt = useGT();
  const m = useMessages();
  return (
    <View className="flex-row items-center gap-3 border-b border-border py-3.5">
      <SymbolView
        name="server.rack"
        size={15}
        tintColorClassName="accent-foreground-muted"
        type="monochrome"
      />
      <View className="min-w-0 flex-1">
        <Text className="font-t3-medium text-sm text-foreground">{machine.name}</Text>
        <Text
          className={
            machineStateIsProblem(machine.state)
              ? "text-xs text-danger-foreground"
              : "text-xs text-foreground-muted"
          }
        >
          {props.releasing
            ? machineStateLabel("releasing", m)
            : machineStateLabel(machine.state, m)}
        </Text>
        <Text className="text-xs text-foreground-muted">
          {machineSpecLabel(machine, m)} · {machineDeletionLabel(machine.expiresAt, props.now, m)}
        </Text>
        {machine.error ? (
          <Text className="text-xs text-danger-foreground">{machine.error}</Text>
        ) : null}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt`Release ${{ name: machine.name }}`}
        accessibilityState={{ disabled: !props.canRelease }}
        disabled={!props.canRelease}
        hitSlop={8}
        onPress={props.onRelease}
        className={`size-9 items-center justify-center rounded-full active:bg-subtle ${props.canRelease ? "" : "opacity-40"}`}
      >
        <SymbolView
          name="trash"
          size={15}
          tintColorClassName="accent-danger-foreground"
          type="monochrome"
        />
      </Pressable>
    </View>
  );
}
