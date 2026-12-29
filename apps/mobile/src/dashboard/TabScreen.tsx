import { useState, type PropsWithChildren } from 'react';
import { RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { colors } from '../theme';
import { useTabBarPadding } from './tabBarSpace';

/** The scrolling page of a tab. Pulling it down asks the home for its latest state. */
export function TabScreen({
  children,
  onRefresh,
}: PropsWithChildren<{ onRefresh: () => void | Promise<unknown> }>) {
  const [refreshing, setRefreshing] = useState(false);
  const tabBarPadding = useTabBarPadding(28);
  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };
  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void refresh()}
          tintColor={colors.blue}
        />
      }
      contentContainerStyle={[styles.scroll, tabBarPadding]}
    >
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 20, paddingTop: 8, gap: 16 },
});
