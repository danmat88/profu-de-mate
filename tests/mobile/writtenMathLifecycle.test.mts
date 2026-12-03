import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { serviceLoader } from '../helpers/loadService.mts';
import { friendlyWrittenMathError } from '../../src/features/analysis/utils/writtenMathErrors.ts';

const alice = { uid: 'alice', isAnonymous: false, providerData: [{ providerId: 'google.com' }] };
function fixture() {
  const auth = { currentUser: { ...alice } as any };
  const disk = new Map<string, string>();
  class File {
    key: string;
    constructor(...parts: string[]) { this.key = parts.join('/'); }
    get exists() { return disk.has(this.key); }
    get size() { return this.textSync().length; }
    textSync() { return disk.get(this.key) ?? ''; }
    async text() { return this.textSync(); }
    write(value: string) { disk.set(this.key, value); }
    delete() { disk.delete(this.key); }
  }
  const load = serviceLoader({
    '@react-native-firebase/app': { getApp() {} },
    '@react-native-firebase/auth': { getAuth: () => auth },
    'expo-file-system': { File, Paths: { cache: 'cache', document: 'documents' } },
    'src/features/capture/services/temporaryImages.ts': { isManagedTemporaryImage: () => true, clearTemporaryCapturedImagesOnStartup() {}, deleteTemporaryCapturedImages() {} },
  });
  return { auth, disk, load, File };
}
const draft = { problem: { version: 1, nodes: [{ type: 'symbol', value: 'x' }] }, solution: { version: 1, nodes: [] } };
const mathInputSource = await readFile(new URL('../../src/features/math/screens/MathInputScreen.tsx', import.meta.url), 'utf8');

test('math drafts persist by account, survive editing sessions and reject stale identity writers', () => {
  const { auth, disk, load } = fixture();
  const sessions = load('src/shared/services/sessionGuard.ts');
  const service = load('src/features/math/services/mathDraft.ts');
  const session = sessions.captureSession();
  assert.equal(service.getCachedMathDraft('solve', session), undefined);
  assert.equal(service.writeMathDraft('solve', draft, session), true);
  assert.equal(JSON.stringify(service.getCachedMathDraft('solve', session)), JSON.stringify(draft));
  assert.equal(JSON.stringify(service.readMathDraft('solve', session)), JSON.stringify(draft));
  auth.currentUser = { ...alice, uid: 'bob' };
  assert.equal(service.writeMathDraft('solve', draft, session), false);
  const bobSession = sessions.captureSession();
  assert.equal(service.getCachedMathDraft('solve', bobSession), undefined);
  assert.equal(service.readMathDraft('solve', bobSession), null);
  assert.equal(disk.size, 0);
});

test('the written editor debounces disk persistence and has no vertical workspace scroll', () => {
  assert.match(mathInputSource, /const SAVE_DELAY_MS = 420/);
  assert.match(mathInputSource, /saveTimer\.current = setTimeout\(\(\) => persistDraft\(\), SAVE_DELAY_MS\)/);
  assert.match(mathInputSource, /AppState\.addEventListener\('change'/);
  assert.doesNotMatch(mathInputSource, /<ScrollView/);
});

test('invalid, expired and future-dated drafts are discarded, and deletion clears both modes', () => {
  const { disk, load } = fixture();
  const session = load('src/shared/services/sessionGuard.ts').captureSession();
  const service = load('src/features/math/services/mathDraft.ts');
  for (const updatedAt of [Date.now() - 8 * 86400000, Date.now() + 86400000]) {
    service.writeMathDraft('solve', draft, session);
    const key = [...disk.keys()][0];
    const value = JSON.parse(disk.get(key)!);
    disk.set(key, JSON.stringify({ ...value, updatedAt }));
    assert.equal(service.readMathDraft('solve', session), null);
  }
  service.writeMathDraft('solve', draft, session);
  service.writeMathDraft('check', draft, session);
  service.clearMathDrafts();
  assert.equal(disk.size, 0);
});

test('written pending analysis resumes without an image and retains the original request ID', async () => {
  const { load, auth } = fixture();
  const service = load('src/features/analysis/services/pendingAnalysis.ts');
  const math = { problemLatex: 'x+1=3' };
  const requestId = 'analysis-abcdef-123456';
  assert.equal(service.savePendingWrittenMath('solve', math, requestId, 'alice'), true);
  const pending = await service.preparePendingAnalysisOnStartup();
  assert.equal(pending.schemaVersion, 3);
  assert.equal(pending.requestId, requestId);
  assert.equal(pending.math.problemLatex, 'x+1=3');
  assert.equal(pending.image, undefined);
  service.clearPendingAnalysis('analysis-different-123456');
  assert.equal(service.getPreparedPendingAnalysis().requestId, requestId);
  auth.currentUser = { ...alice, uid: 'bob' };
  assert.equal(service.getPreparedPendingAnalysis(), null);
});

test('failed disk writes do not publish a resumable typed analysis', async () => {
  const { load, File, disk } = fixture();
  const service = load('src/features/analysis/services/pendingAnalysis.ts');
  await service.preparePendingAnalysisOnStartup();
  const write = File.prototype.write;
  File.prototype.write = () => { throw new Error('No space left'); };
  assert.equal(service.savePendingWrittenMath('solve', { problemLatex: 'x=2' }, 'analysis-abcdef-123456', 'alice'), false);
  assert.equal(service.getPreparedPendingAnalysis(), null);
  assert.equal(disk.size, 0);
  File.prototype.write = write;
  assert.equal(service.savePendingWrittenMath('solve', { problemLatex: 'x=2' }, 'analysis-abcdef-123456', 'alice'), true);
  assert.equal((await service.preparePendingAnalysisOnStartup()).math.problemLatex, 'x=2');
});

test('typed check cannot persist an absent solution or an oversized problem', () => {
  const { load } = fixture();
  const service = load('src/features/analysis/services/pendingAnalysis.ts');
  assert.equal(service.savePendingWrittenMath('check', { problemLatex: 'x=2' }, 'analysis-abcdef-123456', 'alice'), false);
  assert.equal(service.savePendingWrittenMath('solve', { problemLatex: 'x'.repeat(1601) }, 'analysis-abcdef-123456', 'alice'), false);
  assert.equal(service.savePendingWrittenMath('check', { problemLatex: 'x+1=3', solutionLatex: 'x=2' }, 'analysis-abcdef-123456', 'alice'), true);
});

test('typed retry looks up completed results and never sends another analysis or opens an image file', async () => {
  const auth = { currentUser: alice as any };
  const calls: string[] = [];
  let cached = false;
  let sent: any;
  const result = { mode: 'solve', status: 'ready' };
  const load = serviceLoader({
    '@react-native-firebase/app': { getApp() {} }, '@react-native-firebase/auth': { getAuth: () => auth },
    '@react-native-firebase/functions': { getFunctions() {}, httpsCallable: (_f: any, name: string) => async (request: any) => {
      calls.push(name);
      if (name === 'getAnalysisStatus') return { data: cached ? { state: 'completed', response: { lessonId: 'lesson', result } } : { state: 'missing' } };
      sent = request; cached = true;
      return { data: { lessonId: 'lesson', result } };
    } },
    'expo-file-system': { File: class { constructor() { throw Error('typed request must never open a photo'); } } },
    'src/features/math/utils/mathContent.ts': { isMathAnalysis: () => true },
    'src/shared/services/firebase.ts': { initializeVerifiedFirebaseServices: async () => auth.currentUser },
    'src/shared/services/installationIdentity.ts': { getInstallationToken: async () => 'a'.repeat(64) },
  });
  const service = load('src/features/analysis/services/mathAnalysis.ts');
  const math = { problemLatex: 'x+1=3' };
  await service.analyzeOrResumeWrittenMath('solve', math, 'analysis-abcdef-123456', false, () => false, 'alice');
  assert.equal(sent.kind, 'math');
  assert.equal(sent.problemLatex, math.problemLatex);
  assert.equal(sent.imageBase64, undefined);
  await service.analyzeOrResumeWrittenMath('solve', math, 'analysis-abcdef-123456', true, () => false, 'alice');
  assert.deepEqual(calls, ['analyzeMathImage', 'getAnalysisStatus']);
  auth.currentUser = { ...alice, uid: 'bob' };
  await assert.rejects(service.analyzeOrResumeWrittenMath('solve', math, 'analysis-abcdef-123456', false, () => false, 'alice'), { code: 'session/changed' });
  assert.equal(calls.length, 2);
});

test('typed errors never ask for a photograph or reveal provider details', () => {
  for (const code of ['functions/invalid-argument', 'functions/aborted', 'functions/unauthenticated', 'functions/internal', 'functions/failed-precondition']) {
    const text = friendlyWrittenMathError({ code, message: 'sensitive-provider-data' });
    assert.doesNotMatch(text, /fotograf|sensitive-provider-data/i);
  }
  const offlineText = friendlyWrittenMathError({ code: 'offline/unavailable', message: 'offline' });
  assert.match(offlineText, /conexiune la internet/i);
});

test('mathAnalysis coalesces duplicate in-flight requests and recovers completed results after ambiguous transport drops', async () => {
  const auth = { currentUser: alice as any };
  let analyzeCalls = 0;
  let statusCalls = 0;
  let releaseFirst!: (value: unknown) => void;
  const result = { mode: 'solve', status: 'ready' };

  const load = serviceLoader({
    '@react-native-firebase/app': { getApp() {} },
    '@react-native-firebase/auth': { getAuth: () => auth },
    '@react-native-firebase/functions': {
      getFunctions() {},
      httpsCallable: (_f: any, name: string) => async () => {
        if (name === 'getAnalysisStatus') {
          statusCalls += 1;
          return { data: { state: 'completed', response: { lessonId: 'lesson-recovered', result } } };
        }
        analyzeCalls += 1;
        if (analyzeCalls === 1) {
          return new Promise((resolve) => { releaseFirst = resolve; });
        }
        throw Object.assign(new Error('network dropped'), { code: 'functions/unavailable' });
      },
    },
    'expo-file-system': { File: class { async base64() { return 'aW1hZ2U='; } } },
    'src/features/math/utils/mathContent.ts': { isMathAnalysis: () => true },
    'src/shared/services/firebase.ts': { initializeVerifiedFirebaseServices: async () => auth.currentUser },
    'src/shared/services/installationIdentity.ts': { getInstallationToken: async () => 'a'.repeat(64) },
  });
  const service = load('src/features/analysis/services/mathAnalysis.ts');

  // 1. Concurrent callers for the same requestId share one in-flight upload.
  const first = service.analyzeOrResumeMathImage('solve', { uri: 'photo' }, 'analysis-coalesce-111111', false, () => false, 'alice');
  const second = service.analyzeOrResumeMathImage('solve', { uri: 'photo' }, 'analysis-coalesce-111111', true, () => false, 'alice');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(analyzeCalls, 1);
  releaseFirst({ data: { lessonId: 'lesson-1', result } });
  const [res1, res2] = await Promise.all([first, second]);
  assert.equal(res1.lessonId, 'lesson-1');
  assert.equal(res2.lessonId, 'lesson-1');

  // 2. Ambiguous transport drop ('functions/unavailable') checks getAnalysisStatus and recovers completed lesson.
  const recovered = await service.analyzeOrResumeMathImage('solve', { uri: 'photo' }, 'analysis-recover-222222', false, () => false, 'alice');
  assert.equal(recovered.lessonId, 'lesson-recovered');
  assert.equal(statusCalls, 1);
});
