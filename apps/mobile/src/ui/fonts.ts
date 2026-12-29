import { useFonts } from 'expo-font';
import displayMedium from '../../assets/fonts/WixMadeforDisplay-Medium.ttf';
import displaySemiBold from '../../assets/fonts/WixMadeforDisplay-SemiBold.ttf';
import textMedium from '../../assets/fonts/WixMadeforText-Medium.ttf';
import textRegular from '../../assets/fonts/WixMadeforText-Regular.ttf';
import textSemiBold from '../../assets/fonts/WixMadeforText-SemiBold.ttf';
import { fontFamily } from '../theme';

/** True once the texts can be drawn. A font that cannot load never blocks the app. */
export function useAppFonts() {
  const [loaded, error] = useFonts({
    [fontFamily.text]: textRegular,
    [fontFamily.textMedium]: textMedium,
    [fontFamily.textSemiBold]: textSemiBold,
    [fontFamily.display]: displayMedium,
    [fontFamily.displaySemiBold]: displaySemiBold,
  });
  return loaded || error !== null;
}
