import { Pressable, StyleSheet } from 'react-native';

import { Icon } from './Icon';

/** Görüntünün sağ altındaki yarı saydam tam ekran düğmesi (YouTube'daki gibi). */
export function FullscreenButton({ onPress, exit }: { onPress: () => void; exit?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={exit ? 'Tam ekrandan çık' : 'Tam ekran'}
      hitSlop={10}
      style={({ pressed }) => [styles.btn, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Icon name={exit ? 'fullscreen-exit' : 'fullscreen'} size={22} color="#fff" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
});
