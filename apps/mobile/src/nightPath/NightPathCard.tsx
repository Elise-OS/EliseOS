import { useQuery } from '@tanstack/react-query';
import { MoonStar } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { MobileApiError, mobileApi } from '../api';
import type { SavedServer } from '../discovery/types';
import { t } from '../i18n';
import { colors } from '../theme';
import { nightPathCardText } from './night-path-view';
import { NightPathSheet, nightPathsQueryKey } from './NightPathSheet';
import { Card, Row } from '../ui/panel';
import { Text } from '../ui/Text';

/**
 * « Chemin lumineux » card of the home tab: what is set up, and the way into the sheet where
 * paths are listed, paused and edited. Hidden on a box too old to know night paths.
 */
export function NightPathCard({
  server,
  token,
  resident,
  canManage,
}: {
  server: SavedServer;
  token: string;
  resident: string;
  canManage: boolean;
}) {
  const [open, setOpen] = useState(false);
  const overview = useQuery({
    queryKey: nightPathsQueryKey(server),
    queryFn: () => mobileApi.nightPaths(server, token),
  });
  if (overview.error instanceof MobileApiError && overview.error.status === 404) return null;
  const text = nightPathCardText(overview.data, resident);
  const action = canManage ? t('nightPath.cardManage') : t('nightPath.cardView');
  return (
    <>
      <Card style={styles.card}>
        <Row
          first
          icon={MoonStar}
          title={t('nightPath.title')}
          detail={text}
          accessibilityLabel={`${t('nightPath.title')}. ${text} ${action}`}
          onPress={() => setOpen(true)}
        >
          <Text style={styles.action}>{action}</Text>
        </Row>
      </Card>
      {open ? (
        <NightPathSheet
          server={server}
          token={token}
          resident={resident}
          canManage={canManage}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  card: { paddingVertical: 6 },
  action: { marginTop: 6, color: colors.blue, fontSize: 15, lineHeight: 21, fontWeight: '600' },
});
