// React Native's <Switch> with the right thumb colour: react-native-web only uses `thumbColor` while it's off, and
// `activeThumbColor`, which its types don't mention, while it's on (teal if left out).
import { Switch, SwitchProps } from 'react-native';

export function ThemedSwitch({
  value,
  onValueChange,
  trackColor,
  activeColor,
  inactiveColor,
  style,
  disabled,
}: {
  value: boolean;
  onValueChange: (value: boolean) => void;
  trackColor: { false: string; true: string };
  activeColor: string;
  inactiveColor: string;
  style?: SwitchProps['style'];
  disabled?: boolean;
}) {
  const whenOn = { activeThumbColor: activeColor } as Record<string, string>;
  return (
    <Switch
      style={style}
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      trackColor={trackColor}
      thumbColor={value ? activeColor : inactiveColor}
      {...whenOn}
    />
  );
}
