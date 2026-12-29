// Settings > Section Order: choose a section to move it, rename it or make it the one that opens
// first. The same menu as the native apps' (OrderPage in SettingsScreen.kt).
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { PromptModal } from '../../src/components/PromptModal';
import { CardBlock, Hint, ListRow, SettingsPage } from '../../src/components/SettingsKit';
import { useProfiles } from '../../src/context/ProfilesContext';
import { useSectionNames } from '../../src/context/SectionNamesContext';
import { alert, AppAlertButton, menu } from '../../src/lib/alert';
import { SECTION_META } from '../../src/lib/sectionMeta';
import { DEFAULT_SECTION_NAMES } from '../../src/lib/sectionNames';
import { DEFAULT_STARTUP_SCREEN, getStartupScreen, setStartupScreen, StartupSectionId } from '../../src/lib/startupScreen';
import { useStatsAccess } from '../../src/lib/statsAccess';
import { DEFAULT_TAB_ORDER, getTabOrder, primaryCount, setTabOrder } from '../../src/lib/tabOrder';

export default function NavigationSettingsScreen() {
  const { activeProfileId } = useProfiles();
  const { names, setName, resetName } = useSectionNames();
  const seesStats = useStatsAccess();
  const [saved, setOrder] = useState<StartupSectionId[]>(DEFAULT_TAB_ORDER);
  const order = saved.filter((id) => id !== 'stats' || seesStats);
  const [startup, setStartup] = useState<StartupSectionId>(DEFAULT_STARTUP_SCREEN);
  const [renaming, setRenaming] = useState<StartupSectionId | null>(null);
  const failed = (e: unknown) => alert('Couldn’t save', e instanceof Error ? e.message : 'Something went wrong');

  useFocusEffect(
    useCallback(() => {
      getTabOrder(activeProfileId).then(setOrder).catch((e) => console.error('Failed to load tab order', e));
      getStartupScreen(activeProfileId).then(setStartup).catch((e) => console.error('Failed to load startup screen', e));
    }, [activeProfileId])
  );

  const move = (from: number, by: -1 | 1) => {
    const next = [...order];
    next.splice(from + by, 0, ...next.splice(from, 1));
    setOrder(next);
    setTabOrder(activeProfileId, next).catch(failed);
  };
  const open = (id: StartupSectionId, i: number) =>
    menu(names[id], [
      ...(i > 0 ? [{ text: 'Move up', icon: 'chevron-up', onPress: () => move(i, -1) } as AppAlertButton] : []),
      ...(i < order.length - 1 ? [{ text: 'Move down', icon: 'chevron-down', onPress: () => move(i, 1) } as AppAlertButton] : []),
      {
        text: 'Open this on app launch',
        icon: 'play-circle-outline',
        selected: startup === id,
        onPress: () => {
          setStartup(id);
          setStartupScreen(activeProfileId, id).catch(failed);
        },
      },
      { text: 'Rename', icon: 'pencil', onPress: () => setRenaming(id) },
    ]);

  return (
    <SettingsPage title="Section Order">
      <Hint>{`Choose a section to move it, rename it, or open it first. The first ${primaryCount(order)} show in the phone’s nav bar.`}</Hint>
      <CardBlock>
        {order.map((id, i) => (
          <ListRow key={id} label={names[id]} detail={startup === id ? 'Opens when the app starts' : undefined} icon={SECTION_META[id].icon} tint={SECTION_META[id].tint} onPress={() => open(id, i)} />
        ))}
      </CardBlock>
      <PromptModal
        visible={!!renaming}
        title={renaming ? `Rename ${DEFAULT_SECTION_NAMES[renaming]}` : ''}
        initialValue={renaming ? names[renaming] : ''}
        placeholder={renaming ? DEFAULT_SECTION_NAMES[renaming] : ''}
        onCancel={() => setRenaming(null)}
        onConfirm={(name) => {
          if (renaming) (name.trim() ? setName(renaming, name.trim()) : resetName(renaming));
          setRenaming(null);
        }}
      />
    </SettingsPage>
  );
}
