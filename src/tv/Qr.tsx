// A QR code, for carrying on with a phone.
import { useMemo } from 'react';
import { Image, View } from 'react-native';
import qrcode from 'qrcode-generator';

export function Qr({ text, size }: { text: string; size: number }) {
  const uri = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path d="${d}"/></svg>`)}`;
  }, [text]);
  const pad = Math.round(size * 0.08);
  return (
    <View style={{ width: size, height: size, padding: pad, backgroundColor: '#fff', borderRadius: 14 }}>
      <Image source={{ uri }} style={{ width: size - pad * 2, height: size - pad * 2 }} accessibilityLabel="QR code" />
    </View>
  );
}
