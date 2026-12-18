import { useGT, plural, part } from "gt-react-native";
import { Pressable, View } from "react-native";

import { AppText } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";

export function MachinesButton(props: {
  readonly count: number;
  readonly onPress: () => void;
  readonly compact?: boolean;
}) {
  const compact = props.compact ?? true;
  const gt = useGT();
  const count = props.count;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={gt`${plural(
        { count },
        { "=1": "View machine", other: part`View ${{ count }} machines` },
      )}`}
      accessibilityHint={gt`Shows this project's test machines`}
      onPress={props.onPress}
      className={
        compact
          ? "size-11 shrink-0 items-center justify-center rounded-full active:bg-subtle"
          : "h-11 shrink-0 flex-row items-center justify-center gap-2 rounded-full px-4 active:bg-subtle"
      }
    >
      <SymbolView name="server.rack" size={18} tintColorClassName="accent-icon" type="monochrome" />
      {!compact ? (
        <AppText className="font-t3-medium text-xs text-foreground">
          {gt`${plural({ count }, { "=1": "One machine", other: part`${{ count }} machines` })}`}
        </AppText>
      ) : props.count > 1 ? (
        <View className="absolute right-1.5 top-1.5 min-w-4 items-center rounded-full bg-primary px-1">
          <AppText className="text-2xs font-t3-bold text-primary-foreground">{props.count}</AppText>
        </View>
      ) : null}
    </Pressable>
  );
}
