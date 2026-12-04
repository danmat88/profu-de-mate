import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import type { StackScreenProps } from '@react-navigation/stack';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  InteractionManager,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ListRenderItem,
} from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { beginAppTransition } from '../../../shared/context/TransitionMotionContext';
import { useActionToast } from '../../../shared/hooks/useActionToast';
import { useKeyboardHeight } from '../../../shared/hooks/useKeyboardHeight';
import { useReducedMotion } from '../../../shared/hooks/useReducedMotion';
import { useResponsiveLayout } from '../../../shared/hooks/useResponsiveLayout';
import { useScreenMotionActive, useTransitionSettled } from '../../../shared/hooks/useTransitionSettled';
import * as Haptics from '../../../shared/services/haptics';
import { colors, fonts, radii } from '../../../shared/theme';
import { RoyalHeroCanopyBackdrop } from '../../../shared/ui/RoyalHeroCanopyBackdrop';
import type { RootStackParamList } from '../../../shared/types';
import { ActionToast } from '../../../shared/ui/ActionToast';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { CachedInsetRelief, CachedOutsetShadow, CachedSurface, LIQUID_SHADOWS } from '../../../shared/ui/CachedRelief';
import { ComicBackdrop } from '../../../shared/ui/ComicBackdrop';
import { IconButton } from '../../../shared/ui/IconButton';
import { Mascot } from '../../../shared/ui/Mascot';
import { MiniGlyph } from '../../../shared/ui/MiniGlyph';
import { PressableScale } from '../../../shared/ui/PressableScale';
import { SmoothPop, SmoothReveal } from '../../../shared/ui/SmoothReveal';
import { StaggerCardSlot } from '../../../shared/ui/StaggerCardSlot';
import { Text, TextInput } from '../../../shared/ui/Typography';
import { formatRoCount } from '../../../shared/utils/romanianGrammar';
import { FormulaCard } from '../components/FormulaCard';
import { StudyTrackSheet } from '../components/StudyTrackSheet';
import { FORMULAS_CATALOG } from '../data/formulasCatalog';
import { setStudyTrack, useStudyProfile } from '../services/studyStorage';
import {
  FORMULA_CATEGORIES,
  getStudyTrackMeta,
  type FormulaCategoryId,
  type FormulaEntry,
  type StudyTrackId,
} from '../types';
import { toggleFormulaFavoriteWithToast } from '../utils/favoriteFormulaFeedback';
import { prewarmStudyMath } from '../utils/prewarmStudyMath';
import { filterFormulas } from '../utils/studyDocumentBuilder';

type Props = StackScreenProps<RootStackParamList, 'Formulas'>;

function FormulaSeparator() {
  return <View style={styles.separator} />;
}

export function FormulasScreen({ navigation, route }: Props) {
  const isFocused = useIsFocused();
  const frame = useSafeAreaFrame();
  const { gutter, contentWidth, isNarrow } = useResponsiveLayout(frame);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const { keyboardInset, keyboardVisible } = useKeyboardHeight(isFocused);
  const transitionSettled = useTransitionSettled(navigation, reducedMotion);
  const motionActive = useScreenMotionActive(navigation, reducedMotion);
  const profile = useStudyProfile();
  const trackMeta = getStudyTrackMeta(profile.track);

  const [queryText, setQueryText] = useState('');
  const deferredQuery = useDeferredValue(queryText);
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchActivated, setSearchActivated] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<FormulaCategoryId | 'all'>(
    route.params?.initialCategory ?? 'all',
  );
  const [favoritesOnly, setFavoritesOnly] = useState(Boolean(route.params?.initialFavoritesOnly));
  const [trackOnly, setTrackOnly] = useState(
    profile.hasChosenTrack && !route.params?.showAllTracks && !route.params?.initialFavoritesOnly,
  );
  const [filterMotion, setFilterMotion] = useState<{
    direction: -1 | 0 | 1;
    generation: number;
  }>({ direction: 0, generation: 0 });
  const [trackSheetOpen, setTrackSheetOpen] = useState(false);
  const [trackSheetEverOpened, setTrackSheetEverOpened] = useState(false);
  const [listExpanded, setListExpanded] = useState(reducedMotion);

  const listRef = useRef<FlatList<FormulaEntry>>(null);
  const openingRef = useRef(false);

  // Stagger full list expansion one frame after the visible cards upgrade to SVG
  // vectors so Android never bursts SearchInput + 25 cards + SVG ASTs on one tick.
  useEffect(() => {
    if (!transitionSettled) {
      setListExpanded(reducedMotion);
      return undefined;
    }
    if (reducedMotion) {
      setListExpanded(true);
      return undefined;
    }
    const raf = requestAnimationFrame(() => {
      setListExpanded(true);
    });
    return () => cancelAnimationFrame(raf);
  }, [reducedMotion, transitionSettled]);

  useFocusEffect(useCallback(() => {
    openingRef.current = false;
  }, []));

  const favoriteSet = useMemo(() => new Set(profile.favoriteFormulaIds), [profile.favoriteFormulaIds]);

  const trackScopedFormulas = useMemo(
    () => (trackOnly && profile.hasChosenTrack
      ? FORMULAS_CATALOG.filter((item) => item.tracks.includes(profile.track))
      : FORMULAS_CATALOG),
    [profile.hasChosenTrack, profile.track, trackOnly],
  );

  const availableCategories = useMemo(() => {
    const present = new Set(trackScopedFormulas.map((item) => item.category));
    return FORMULA_CATEGORIES.filter((cat) => present.has(cat.id));
  }, [trackScopedFormulas]);

  const scopedFavoriteCount = useMemo(
    () => trackScopedFormulas.filter((item) => favoriteSet.has(item.id)).length,
    [favoriteSet, trackScopedFormulas],
  );

  useEffect(() => {
    if (selectedCategory !== 'all' && !availableCategories.some((cat) => cat.id === selectedCategory)) {
      setSelectedCategory('all');
    }
  }, [availableCategories, selectedCategory]);

  const filteredFormulas = useMemo(
    () => filterFormulas(FORMULAS_CATALOG, {
      track: trackOnly && profile.hasChosenTrack ? profile.track : null,
      category: selectedCategory,
      query: deferredQuery,
      favoritesOnly,
      favoriteIds: profile.favoriteFormulaIds,
    }),
    [deferredQuery, favoritesOnly, profile.favoriteFormulaIds, profile.hasChosenTrack, profile.track, selectedCategory, trackOnly],
  );

  const renderedFormulas = useMemo(
    () => (listExpanded || filteredFormulas.length <= 4 ? filteredFormulas : filteredFormulas.slice(0, 4)),
    [filteredFormulas, listExpanded],
  );

  const visibleIds = useMemo(
    () => filteredFormulas.map((item) => item.id),
    [filteredFormulas],
  );

  const openTrackPicker = () => {
    Keyboard.dismiss();
    Haptics.selection();
    setTrackSheetEverOpened(true);
    setTrackSheetOpen(true);
  };

  const triggerFilterCascade = useCallback((direction: -1 | 0 | 1) => {
    setFilterMotion((current) => ({
      direction,
      generation: current.generation + 1,
    }));
  }, []);

  const chooseCategory = useCallback((next: FormulaCategoryId | 'all') => {
    if (Keyboard.isVisible()) Keyboard.dismiss();
    Haptics.selection();
    const resolvedNext: FormulaCategoryId | 'all' = next !== 'all' && selectedCategory === next ? 'all' : next;
    if (resolvedNext === selectedCategory) return;
    const categoryIndex = (id: FormulaCategoryId | 'all') => (
      id === 'all' ? 0 : availableCategories.findIndex((cat) => cat.id === id) + 1
    );
    const nextDirection: -1 | 1 = categoryIndex(resolvedNext) > categoryIndex(selectedCategory) ? 1 : -1;
    setSelectedCategory(resolvedNext);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    triggerFilterCascade(nextDirection);
  }, [availableCategories, selectedCategory, triggerFilterCascade]);

  const { toast, showToast, hideToast } = useActionToast();

  const handleSelectTrack = (next: StudyTrackId) => {
    if (Keyboard.isVisible()) Keyboard.dismiss();
    setStudyTrack(next);
    setTrackOnly(true);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    triggerFilterCascade(0);
    showToast({
      message: `Nivel activ: ${getStudyTrackMeta(next).label}`,
      tone: 'lime',
    });
  };

  const openFormula = useCallback((formula: FormulaEntry) => {
    if (openingRef.current) return;
    if (keyboardVisible) Keyboard.dismiss();
    openingRef.current = true;
    beginAppTransition();
    navigation.navigate('FormulaDetail', {
      formulaId: formula.id,
      formulaIds: visibleIds,
    });
  }, [keyboardVisible, navigation, visibleIds]);

  const handleToggleFavorite = useCallback((formulaId: string) => {
    if (Keyboard.isVisible()) Keyboard.dismiss();
    toggleFormulaFavoriteWithToast(formulaId, showToast);
  }, [showToast]);

  const resetFilters = () => {
    if (Keyboard.isVisible()) Keyboard.dismiss();
    Haptics.selection();
    setQueryText('');
    setSelectedCategory('all');
    setFavoritesOnly(false);
    setTrackOnly(false);
    triggerFilterCascade(-1);
  };

  // Quietly pre-flatten the first visible formula sheets while idle so tapping
  // any card opens FormulaDetail in 0ms JS math time with zero morphing.
  useEffect(() => {
    if (!transitionSettled || filteredFormulas.length === 0) return undefined;
    const task = InteractionManager.runAfterInteractions(() => {
      const top = filteredFormulas.slice(0, 6);
      for (const entry of top) {
        prewarmStudyMath({
          displayLatex: [
            entry.formulaLatex,
            ...(entry.formulas?.map((item) => item.latex) ?? []),
          ],
          inlineTexts: [
            entry.whenToUse,
            entry.pitfall,
            ...(entry.formulas?.map((item) => item.label) ?? []),
          ],
          blocks: entry.example,
        });
      }
    });
    return () => task.cancel();
  }, [filteredFormulas, transitionSettled]);

  const renderItem = useCallback<ListRenderItem<FormulaEntry>>(({ item, index }) => (
    <StaggerCardSlot
      index={index}
      generation={filterMotion.generation}
      direction={filterMotion.direction}
      motionActive={transitionSettled}
      reducedMotion={reducedMotion}
      maxAnimatedIndex={5}
    >
      <FormulaCard
        formula={item}
        isFavorite={favoriteSet.has(item.id)}
        onOpen={openFormula}
        onToggleFavorite={handleToggleFavorite}
      />
    </StaggerCardSlot>
  ), [favoriteSet, filterMotion.direction, filterMotion.generation, handleToggleFavorite, openFormula, reducedMotion, transitionSettled]);

  const keyExtractor = useCallback((item: FormulaEntry) => item.id, []);
  const mountSearchInput = transitionSettled || searchActivated;
  const searchPlaceholder = isNarrow ? 'Caută o formulă' : 'Caută formule: Pitagora, delta, logaritmi...';
  const sheetCountLabel = formatRoCount(filteredFormulas.length, 'fișă', 'fișe').toUpperCase();
  const eyebrowText = trackOnly && profile.hasChosenTrack
    ? `${trackMeta.shortLabel.toUpperCase()} · ${sheetCountLabel}`
    : `TOATĂ PROGRAMA · ${sheetCountLabel}`;
  const listBottomPadding = keyboardVisible ? 18 : Math.max(insets.bottom, 16) + 22;

  return (
    <View style={styles.safe}>
      <ComicBackdrop />

      {/* Full-bleed curved Sapphire-Cyan formulas library canopy */}
      <View style={[styles.canopy, { paddingTop: insets.top ?? 0 }]}>
        <LinearGradient
          colors={['#1E8EE2', '#2E4DE8', '#3F1EC6', '#2B1098']}
          start={{ x: 0.06, y: 0 }}
          end={{ x: 0.94, y: 1 }}
          style={styles.fill}
        />
        <RoyalHeroCanopyBackdrop showGradient={false} />

        <View style={[styles.canopyInner, { width: contentWidth }]}>
          <View style={styles.canopyRow}>
            <IconButton
              label="Înapoi"
              onPress={() => {
                Keyboard.dismiss();
                beginAppTransition();
                navigation.goBack();
              }}
              size={42}
              backdrop={(
                <CachedOutsetShadow
                  borderRadius={21}
                  shadow={LIQUID_SHADOWS.canopyGlassOutset}
                  padTop={10}
                  padX={14}
                  padBottom={18}
                />
              )}
            >
              <MiniGlyph name="back" size={18} color={colors.violetDeep} />
            </IconButton>

            <View style={styles.canopyCopy}>
              <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={styles.canopyTitle}>
                Formule <Text style={styles.canopyTitleAccent}>&amp; Fișe</Text>
              </Text>
              <View style={styles.canopyEyebrowRow}>
                <View style={styles.canopyEyebrowDot} />
                <Text maxFontSizeMultiplier={1.15} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76} style={styles.canopyEyebrow}>
                  {eyebrowText}
                </Text>
              </View>
            </View>

            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={profile.hasChosenTrack ? 'Schimbă nivelul de studiu' : 'Alege nivelul de studiu'}
              pressedScale={0.95}
              haptic="selection"
              onPress={openTrackPicker}
              backdrop={(
                <CachedOutsetShadow
                  borderRadius={radii.pill}
                  shadow={LIQUID_SHADOWS.canopyGlassOutset}
                  padTop={10}
                  padX={14}
                  padBottom={18}
                />
              )}
              contentStyle={[styles.trackPill, !profile.hasChosenTrack && styles.trackPillUnchosen]}
            >
              <CachedInsetRelief
                borderRadius={radii.pill}
                shadow={profile.hasChosenTrack ? LIQUID_SHADOWS.cardInsetSoft : LIQUID_SHADOWS.goldSoftInset}
                zIndex={0}
              />
              <View style={[styles.trackPillDot, !profile.hasChosenTrack && styles.trackPillDotUnchosen]} />
              <Text
                maxFontSizeMultiplier={1.15}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.74}
                style={[styles.trackPillText, !profile.hasChosenTrack && styles.trackPillTextUnchosen]}
              >
                {profile.hasChosenTrack ? `${trackMeta.shortLabel} ▾` : 'Nivel ▾'}
              </Text>
            </PressableScale>
          </View>
        </View>
      </View>

      <View style={[styles.flex, keyboardVisible && { paddingBottom: keyboardInset }]}>
        {/* Elevated 3D search box straddling the curved canopy horizon */}
        <Pressable
          accessible={false}
          onPress={Keyboard.dismiss}
          style={[styles.controls, { paddingHorizontal: gutter }]}
        >
          <View style={[styles.controlsInner, { maxWidth: contentWidth }]}>
            <View style={styles.searchBoxWrap}>
              <CachedOutsetShadow
                borderRadius={radii.pill}
                shadow={LIQUID_SHADOWS.cardOutset}
                padTop={10}
                padX={14}
                padBottom={18}
              />
              <View style={[styles.searchBox, searchFocused && styles.searchBoxFocused]}>
                <LinearGradient
                  pointerEvents="none"
                  colors={['#FFFFFF', '#FBF8FF']}
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 1 }}
                  style={styles.fill}
                />
                <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.cardInsetSoft} zIndex={0} />
                <AppIcon name="search" size={22} />
              {mountSearchInput ? (
                <TextInput
                  autoFocus={searchActivated}
                  autoCorrect={false}
                  returnKeyType="search"
                  value={queryText}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setSearchFocused(false)}
                  onChangeText={setQueryText}
                  onSubmitEditing={() => Keyboard.dismiss()}
                  placeholder={searchPlaceholder}
                  placeholderTextColor={colors.inkSoft}
                  selectionColor={colors.violet}
                  style={styles.searchInput}
                />
              ) : (
                <Pressable
                  accessibilityRole="search"
                  accessibilityLabel={searchPlaceholder}
                  onPress={() => setSearchActivated(true)}
                  style={styles.searchPlaceholderTouch}
                >
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={styles.searchPlaceholderText}>{searchPlaceholder}</Text>
                </Pressable>
              )}
              {queryText ? (
                <SmoothPop fromScale={0.7}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Șterge căutarea"
                    hitSlop={9}
                    onPress={() => setQueryText('')}
                    style={styles.clearSearch}
                  >
                    <MiniGlyph name="close" size={14} color={colors.ink} />
                  </Pressable>
                </SmoothPop>
              ) : null}
              {searchFocused || keyboardVisible ? (
                <SmoothPop fromScale={0.82}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Ascunde tastatura"
                    hitSlop={6}
                    onPress={() => {
                      Haptics.selection();
                      Keyboard.dismiss();
                    }}
                    style={({ pressed }) => [styles.dismissSearchChip, pressed && styles.pressed]}
                  >
                    <Text style={styles.dismissSearchText}>Gata</Text>
                  </Pressable>
                </SmoothPop>
              ) : null}
            </View>
            </View>

            <View style={styles.scopeRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: trackOnly && profile.hasChosenTrack }}
                onPress={() => {
                  if (Keyboard.isVisible()) Keyboard.dismiss();
                  Haptics.selection();
                  if (!profile.hasChosenTrack) {
                    openTrackPicker();
                    return;
                  }
                  setTrackOnly((value) => !value);
                  listRef.current?.scrollToOffset({ offset: 0, animated: false });
                  triggerFilterCascade(0);
                }}
                style={({ pressed }) => [styles.scopeChip, pressed && styles.pressed]}
              >
                <CachedSurface
                  borderRadius={radii.pill}
                  backgroundColor={trackOnly && profile.hasChosenTrack ? colors.violetSoft : '#FFFFFF'}
                  shadow={LIQUID_SHADOWS.chipSurface}
                  borderWidth={1.15}
                  borderColor={trackOnly && profile.hasChosenTrack ? 'rgba(124, 60, 255, 0.36)' : '#FFFFFF'}
                  padTop={5}
                  padX={7}
                  padBottom={9}
                />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.84}
                  style={[styles.scopeChipText, trackOnly && profile.hasChosenTrack && styles.scopeChipTextActive]}
                >
                  {trackOnly && profile.hasChosenTrack ? `✦ ${trackMeta.shortLabel}` : 'Toată programa'}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: favoritesOnly }}
                onPress={() => {
                  if (Keyboard.isVisible()) Keyboard.dismiss();
                  Haptics.selection();
                  setFavoritesOnly((value) => !value);
                  listRef.current?.scrollToOffset({ offset: 0, animated: false });
                  triggerFilterCascade(0);
                }}
                style={({ pressed }) => [styles.scopeChip, pressed && styles.pressed]}
              >
                <CachedSurface
                  borderRadius={radii.pill}
                  backgroundColor={favoritesOnly ? '#FFF4C8' : '#FFFFFF'}
                  shadow={favoritesOnly ? LIQUID_SHADOWS.orbGoldSurface : LIQUID_SHADOWS.chipSurface}
                  borderWidth={1.15}
                  borderColor={favoritesOnly ? '#FFE084' : '#FFFFFF'}
                  padTop={5}
                  padX={7}
                  padBottom={9}
                />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.84}
                  style={[styles.scopeChipText, favoritesOnly && styles.favChipTextActive]}
                >
                  ★ Favorite ({scopedFavoriteCount})
                </Text>
              </Pressable>
            </View>
          </View>
        </Pressable>

        <View style={styles.categoryStripWrap}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.categoryStrip, { paddingHorizontal: gutter }]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: selectedCategory === 'all' }}
              onPress={() => chooseCategory('all')}
              style={({ pressed }) => [styles.catPill, pressed && styles.pressed]}
            >
              <CachedSurface
                borderRadius={radii.pill}
                backgroundColor={selectedCategory === 'all' ? colors.violet : '#FFFFFF'}
                shadow={selectedCategory === 'all' ? LIQUID_SHADOWS.pillActiveViolet : LIQUID_SHADOWS.chipSurface}
                borderWidth={1.1}
                borderColor={selectedCategory === 'all' ? 'rgba(255, 255, 255, 0.34)' : '#FFFFFF'}
                padTop={6}
                padX={9}
                padBottom={11}
              />
              <Text style={[styles.catPillText, selectedCategory === 'all' && styles.catPillTextActive]}>
                Toate
              </Text>
            </Pressable>

            {availableCategories.map((category) => {
              const active = selectedCategory === category.id;
              return (
                <Pressable
                  key={category.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => chooseCategory(category.id)}
                  style={({ pressed }) => [styles.catPill, pressed && styles.pressed]}
                >
                  <CachedSurface
                    borderRadius={radii.pill}
                    backgroundColor={active ? colors.violet : '#FFFFFF'}
                    shadow={active ? LIQUID_SHADOWS.pillActiveViolet : LIQUID_SHADOWS.chipSurface}
                    borderWidth={1.1}
                    borderColor={active ? 'rgba(255, 255, 255, 0.34)' : '#FFFFFF'}
                    padTop={6}
                    padX={9}
                    padBottom={11}
                  />
                  <View style={[styles.catDot, { backgroundColor: active ? colors.lime : category.accent }]} />
                  <Text style={[styles.catPillText, active && styles.catPillTextActive]}>
                    {category.shortLabel}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        <FlatList
          ref={listRef}
          data={renderedFormulas}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          ItemSeparatorComponent={FormulaSeparator}
          ListEmptyComponent={(
            <SmoothReveal distance={14} duration={240}>
              <Pressable
                accessible={false}
                onPress={Keyboard.dismiss}
                style={styles.emptyState}
              >
                <Mascot pose="thinking" size={108} active={motionActive} />
                <Text style={styles.emptyTitle}>
                  {favoritesOnly && !queryText.trim()
                    ? 'Nicio formulă favorită aici'
                    : 'Nu am găsit această formulă'}
                </Text>
                <Text style={styles.emptyText}>
                  {favoritesOnly && !queryText.trim()
                    ? profile.favoriteFormulaIds.length === 0
                      ? 'Apasă pe steluța ☆ din dreptul formulelor importante ca să le ai la îndemână înainte de test.'
                      : 'Nu ai favorite pentru filtrul curent. Afișează toată programa ca să vezi toate formulele salvate.'
                    : 'Încearcă un alt cuvânt-cheie sau afișează toate formulele din programă.'}
                </Text>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Arată toate formulele"
                  pressedScale={0.97}
                  haptic="selection"
                  onPress={resetFilters}
                  backdrop={(
                    <CachedOutsetShadow
                      borderRadius={radii.pill}
                      shadow={LIQUID_SHADOWS.limeOutset}
                      padTop={8}
                      padX={14}
                      padBottom={16}
                    />
                  )}
                  style={styles.resetButtonWrap}
                  contentStyle={styles.resetButton}
                >
                  <LinearGradient
                    pointerEvents="none"
                    colors={['#FFE278', '#FFC02E', '#EA940A']}
                    start={{ x: 0.08, y: 0 }}
                    end={{ x: 0.92, y: 1 }}
                    style={styles.fill}
                  />
                  <CachedInsetRelief borderRadius={radii.pill} shadow={LIQUID_SHADOWS.limeInset} zIndex={1} />
                  <Text style={styles.resetButtonText}>Arată toate formulele</Text>
                </PressableScale>
              </Pressable>
            </SmoothReveal>
          )}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          removeClippedSubviews={false}
          initialNumToRender={4}
          maxToRenderPerBatch={2}
          updateCellsBatchingPeriod={48}
          windowSize={5}
          contentContainerStyle={[
            styles.listContent,
            { paddingHorizontal: gutter, paddingBottom: listBottomPadding },
          ]}
        />
      </View>

      {trackSheetEverOpened ? (
        <StudyTrackSheet
          visible={trackSheetOpen}
          selectedTrack={profile.hasChosenTrack ? profile.track : null}
          onSelect={handleSelectTrack}
          onClose={() => setTrackSheetOpen(false)}
        />
      ) : null}

      <ActionToast toast={toast} bottomOffset={Math.max(insets.bottom, 16) + 14} onDismiss={hideToast} />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  flex: { flex: 1, minHeight: 0 },

  canopy: {
    width: '100%',
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
    paddingBottom: 34,
    position: 'relative',
    zIndex: 4,
  },
  canopyGlowCyan: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    top: -80,
    left: -50,
    backgroundColor: 'rgba(67, 214, 230, 0.24)',
  },
  canopyGlowRight: {
    position: 'absolute',
    width: 200,
    height: 200,
    borderRadius: 100,
    top: -40,
    right: -40,
    backgroundColor: 'rgba(255, 196, 46, 0.14)',
  },
  canopyOrbitArc: {
    position: 'absolute',
    width: 270,
    height: 270,
    borderRadius: 135,
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    top: -120,
    right: -80,
  },
  canopyGlyphPi: {
    position: 'absolute',
    right: 98,
    bottom: 12,
    fontFamily: fonts.display,
    fontSize: 28,
    color: 'rgba(255, 255, 255, 0.12)',
    transform: [{ rotate: '-10deg' }],
  },
  canopyGlyphRoot: {
    position: 'absolute',
    left: 24,
    bottom: 10,
    fontFamily: fonts.display,
    fontSize: 22,
    color: 'rgba(255, 196, 46, 0.24)',
  },
  canopyInner: {
    maxWidth: 560,
    alignSelf: 'center',
    paddingTop: 6,
  },
  canopyRow: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  canopyCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  canopyTitle: {
    fontFamily: fonts.display,
    color: colors.paper,
    fontSize: 23,
    lineHeight: 27,
    letterSpacing: -0.3,
    textShadowColor: 'rgba(18, 6, 62, 0.28)',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 3,
  },
  canopyTitleAccent: {
    color: colors.lime,
  },
  canopyEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  canopyEyebrowDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.5,
    backgroundColor: colors.lime,
  },
  canopyEyebrow: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    color: 'rgba(240, 245, 255, 0.92)',
    fontSize: 10,
    letterSpacing: 0.9,
    includeFontPadding: false,
  },
  trackPill: {
    minHeight: 38,
    borderRadius: radii.pill,
    borderWidth: 1.2,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  trackPillDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.5,
    backgroundColor: colors.cyanDeep,
    zIndex: 2,
  },
  trackPillUnchosen: {
    backgroundColor: '#FFF7CF',
    borderColor: '#FFF0A8',
  },
  trackPillDotUnchosen: {
    backgroundColor: colors.goldDeep,
  },
  trackPillText: {
    fontFamily: fonts.bodyBold,
    color: colors.violetDeep,
    fontSize: 11.5,
    includeFontPadding: false,
    zIndex: 2,
  },
  trackPillTextUnchosen: {
    color: '#6E4600',
  },

  controls: { marginTop: -23, zIndex: 8 },
  controlsInner: { width: '100%', alignSelf: 'center', gap: 9 },
  searchBoxWrap: { position: 'relative' },
  searchBox: {
    height: 48,
    borderWidth: 1.3,
    borderColor: '#FFFFFF',
    borderRadius: radii.pill,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 8,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  searchBoxFocused: {
    borderColor: colors.violet,
  },
  searchInput: {
    flex: 1,
    height: 42,
    paddingVertical: 0,
    fontFamily: fonts.bodyMedium,
    color: colors.ink,
    fontSize: 13.5,
    zIndex: 2,
  },
  searchPlaceholderTouch: { flex: 1, height: 42, justifyContent: 'center', zIndex: 2 },
  searchPlaceholderText: { fontFamily: fonts.bodyMedium, color: colors.inkMuted, fontSize: 13.5 },
  clearSearch: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.violetSoft,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  dismissSearchChip: {
    minHeight: 28,
    paddingHorizontal: 10,
    borderRadius: radii.pill,
    backgroundColor: colors.violet,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    zIndex: 2,
  },
  dismissSearchText: {
    fontFamily: fonts.bodyBold,
    color: colors.paper,
    fontSize: 11.5,
    includeFontPadding: false,
  },
  scopeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  scopeChip: {
    flex: 1,
    minHeight: 38,
    borderRadius: radii.pill,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  scopeChipText: {
    fontFamily: fonts.bodyBold,
    color: colors.inkSoft,
    fontSize: 12,
    lineHeight: 15,
    includeFontPadding: false,
    zIndex: 2,
  },
  scopeChipTextActive: {
    color: colors.violetDeep,
  },
  favChipTextActive: {
    color: '#7D4E00',
  },
  categoryStripWrap: {
    marginTop: 10,
    marginBottom: 4,
  },
  categoryStrip: {
    gap: 8,
    paddingTop: 6,
    paddingBottom: 12,
    alignItems: 'center',
  },
  catPill: {
    minHeight: 35,
    borderRadius: radii.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 6,
    position: 'relative',
  },
  catDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    zIndex: 2,
  },
  catPillText: {
    fontFamily: fonts.bodyBold,
    color: colors.inkSoft,
    fontSize: 12,
    lineHeight: 15,
    includeFontPadding: false,
    zIndex: 2,
  },
  catPillTextActive: {
    color: colors.paper,
  },
  listContent: {
    flexGrow: 1,
    paddingTop: 8,
  },
  separator: { height: 11 },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingTop: 34,
    paddingBottom: 24,
  },
  emptyTitle: {
    marginTop: 12,
    fontFamily: fonts.display,
    color: colors.ink,
    fontSize: 20,
    lineHeight: 24,
    textAlign: 'center',
  },
  emptyText: {
    marginTop: 6,
    maxWidth: 310,
    fontFamily: fonts.body,
    color: colors.inkSoft,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  resetButtonWrap: {
    marginTop: 16,
  },
  resetButton: {
    minHeight: 46,
    paddingHorizontal: 22,
    borderRadius: radii.pill,
    borderWidth: 1.25,
    borderColor: '#FFF0B0',
    backgroundColor: colors.lime,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
  },
  resetButtonText: {
    fontFamily: fonts.bodyBold,
    color: colors.ink,
    fontSize: 13.5,
    zIndex: 2,
  },
  pressed: { opacity: 0.82 },
});
