// A card that opens on a press and shows a menu when it's held, or right-clicked with a mouse.
import React from 'react';
import { TouchableOpacity, TouchableOpacityProps, View } from 'react-native';

export function HoldCard({ onHold, ...props }: Omit<TouchableOpacityProps, 'onLongPress'> & { onHold: () => void }) {
  // The wrapper takes no space of its own. A touch hold never gets here: TouchableOpacity keeps that one.
  const rightClick = {
    onContextMenu: (e: { preventDefault: () => void }) => {
      e.preventDefault();
      onHold();
    },
  };
  return (
    <View style={{ display: 'contents' }} {...rightClick}>
      <TouchableOpacity {...props} onLongPress={onHold} />
    </View>
  );
}
