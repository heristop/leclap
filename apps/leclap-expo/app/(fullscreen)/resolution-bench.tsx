import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Asset } from 'expo-asset';
import { colors, spacing, typography } from '@/src/styles/theme';
import {
  benchMatrix,
  serializeBenchReport,
  type BenchCase,
  type BenchCaseResult,
  type BenchReport,
} from '@/src/services/compile/resolution-bench';
import { benchRowText } from '@/src/services/compile/resolution-bench-format';
import { describeResume, resumeState, type BenchProgress } from '@/src/services/compile/resolution-bench-runner';
import {
  benchPlatform,
  describeDevice,
  loadBenchState,
  reportFor,
  resetBench,
  runDeviceBench,
} from '@/src/services/compile/resolution-bench-device';

/**
 * Developer screen for the on-device 4K bench (issue #212): leclap://resolution-bench, optionally with
 * ?label=<phone name> to tell phones apart in a pasted report. Nothing links here; like the other device
 * checks it is reached by deep link. It renders a fixed matrix of 5 s clips (encoder x 1080p/2160p x
 * landscape/portrait) with the device's resolution limits lifted for the bench only, then shows a JSON report.
 */
const STATUS_COLOR = { ok: colors.success, error: colors.error, crashed: colors.error };

const VERDICT_TEXT = {
  capable: 'CAPABLE: this phone rendered both 2160p frames in time.',
  refuse: 'REFUSE: this phone did not render 2160p well enough.',
  inconclusive: 'INCONCLUSIVE: the baseline or a case is missing; rerun.',
} as const;

const CASES = benchMatrix(benchPlatform);

async function sampleClip(): Promise<string> {
  const asset = await Asset.fromModule(require('../../assets/sample.mp4')).downloadAsync();

  return asset.localUri ?? asset.uri;
}

function caseStatus(result: BenchCaseResult | undefined, rendering: boolean): string {
  if (result) {
    return benchRowText(result);
  }

  return rendering ? 'rendering...' : 'pending';
}

function CaseRow({
  benchCase,
  result,
  rendering,
}: {
  benchCase: BenchCase;
  result?: BenchCaseResult;
  rendering: boolean;
}) {
  const color = result ? STATUS_COLOR[result.outcome] : colors.monitorSecondary;

  return (
    <View style={styles.caseBlock}>
      <Text style={[styles.row, { color: colors.monitorText }]}>{benchCase.id}</Text>
      <Text style={[styles.row, { color }]}>{caseStatus(result, rendering)}</Text>
    </View>
  );
}

function ReportBlock({ report }: { report: BenchReport }) {
  const json = serializeBenchReport(report);

  return (
    <View style={styles.reportBlock}>
      <Text style={styles.title}>{VERDICT_TEXT[report.verdict.device]}</Text>
      {report.verdict.reasons.map((reason) => (
        <Text key={reason} style={styles.row}>
          {reason}
        </Text>
      ))}
      <Pressable
        onPress={() => {
          Share.share({ message: json, title: 'LeClap 4K bench report' }).catch(() => null);
        }}
        style={styles.button}
      >
        <Text style={styles.buttonText}>Share report (JSON)</Text>
      </Pressable>
      <Text selectable style={styles.json}>
        {json}
      </Text>
    </View>
  );
}

export default function ResolutionBenchScreen() {
  const { label } = useLocalSearchParams<{ label?: string }>();
  const [results, setResults] = useState<BenchCaseResult[]>([]);
  const [active, setActive] = useState<BenchProgress | null>(null);
  const [report, setReport] = useState<BenchReport | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const device = describeDevice(label);

  // A relaunch after the app was killed mid-case shows what was measured, and which case died.
  useEffect(() => {
    loadBenchState()
      .then((saved) => {
        if (!saved) {
          return;
        }

        const resumed = resumeState(saved, CASES);

        setResults(resumed.results);
        setNotice(describeResume(saved, CASES.length));

        if (resumed.results.length === CASES.length) {
          setReport(reportFor(saved.startedAt, resumed.results, label));
        }
      })
      .catch(() => null);
  }, [label]);

  function onProgress(progress: BenchProgress): void {
    setActive(progress.phase === 'running' ? progress : null);

    const { result } = progress;

    if (result) {
      setResults((previous) => [...previous.filter((r) => r.id !== result.id), result]);
    }
  }

  async function start(): Promise<void> {
    setFailure(null);
    setReport(null);
    setNotice(null);
    setBusy(true);

    try {
      const finished = await runDeviceBench({ clipPath: await sampleClip(), label, onProgress });

      setResults(finished.cases);
      setReport(finished);
    } catch (error) {
      setFailure(String(error));
    } finally {
      setActive(null);
      setBusy(false);
    }
  }

  async function reset(): Promise<void> {
    await resetBench();
    setResults([]);
    setReport(null);
    setNotice(null);
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>4K bench (issue 212)</Text>
      <Text style={styles.meta}>{`${device.model}  ${device.platform} ${device.osVersion}  ${label ?? ''}`}</Text>
      <Text style={styles.meta}>
        Keep the screen on and the phone plugged in: each case renders a real 5 s video and 2160p can take minutes.
      </Text>
      {notice && <Text style={styles.notice}>{notice}</Text>}
      {failure && <Text style={[styles.row, { color: colors.error }]}>{failure}</Text>}

      <View style={styles.buttons}>
        <Pressable
          disabled={busy}
          onPress={() => {
            start().catch(() => null);
          }}
          style={[styles.button, busy && styles.disabled]}
        >
          <Text style={styles.buttonText}>{results.length > 0 ? 'Continue' : 'Start bench'}</Text>
        </Pressable>
        <Pressable
          disabled={busy}
          onPress={() => {
            reset().catch(() => null);
          }}
          style={[styles.button, styles.secondary, busy && styles.disabled]}
        >
          <Text style={styles.buttonText}>Reset</Text>
        </Pressable>
      </View>

      {active && (
        <View style={styles.progress}>
          <ActivityIndicator color={colors.monitorText} />
          <Text style={styles.meta}>{`Case ${active.index + 1}/${active.total}: ${active.case.id}`}</Text>
        </View>
      )}

      {CASES.map((benchCase) => (
        <CaseRow
          key={benchCase.id}
          benchCase={benchCase}
          result={results.find((r) => r.id === benchCase.id)}
          rendering={active?.case.id === benchCase.id}
        />
      ))}

      {report && <ReportBlock report={report} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.monitorBackground },
  content: { padding: spacing.m, paddingTop: spacing.xxl, gap: spacing.s },
  title: { ...typography.subtitle, color: colors.monitorText },
  meta: { ...typography.caption, color: colors.monitorSecondary },
  notice: { ...typography.caption, color: colors.accent },
  buttons: { flexDirection: 'row', gap: spacing.s, marginTop: spacing.s },
  button: {
    backgroundColor: colors.primary,
    paddingVertical: spacing.s,
    paddingHorizontal: spacing.m,
    borderRadius: 8,
  },
  secondary: { backgroundColor: colors.primaryDark },
  disabled: { opacity: 0.4 },
  buttonText: { ...typography.caption, color: colors.onPrimary },
  progress: { flexDirection: 'row', alignItems: 'center', gap: spacing.s },
  caseBlock: { marginTop: spacing.s },
  row: { ...typography.caption, color: colors.monitorSecondary, fontFamily: 'System' },
  reportBlock: { marginTop: spacing.l, gap: spacing.s },
  json: { ...typography.caption, color: colors.monitorSecondary, fontFamily: 'System' },
});
