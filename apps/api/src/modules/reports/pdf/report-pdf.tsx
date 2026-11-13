import {
  formatDateRange,
  formatLongDate,
  formatNaira,
  formatPercent,
  type LocalDate,
  type ReportSnapshot,
} from '@feewise/shared';
import type { ReactElement, ReactNode } from 'react';

// The Fee Reconciliation Report (PLAN.md §8) as an A4 PDF. Drawn from the snapshot only, so a report never changes.
// react-pdf is ESM-only and the API is CommonJS, so it is loaded with a dynamic import.

type ReactPdf = typeof import('@react-pdf/renderer', { with: { 'resolution-mode': 'import' } });
type Style = Parameters<ReactPdf['StyleSheet']['create']>[0][string];

const C = {
  green: '#1e5b4f',
  greenDark: '#143f37',
  cream: '#fbf7f0',
  ink: '#1f2a2e',
  muted: '#5b6b70',
  line: '#e6dfd3',
  amberText: '#8a5a0b',
  amberBg: '#fdf1dc',
  clay: '#b5472f',
  clayBg: '#fbe9e4',
  ok: '#2f7d4f',
  barQuiet: '#c9d6d1',
};

// The full Inter font, not a web subset: one file holds ₦ (U+20A6), the digits and Yoruba/Igbo accented letters.
// A fallback between subsets would embed a fresh copy of the font for every amount (PLAN.md §1).
const BODY = 'Inter';
const DISPLAY = ['Fraunces', 'Inter'];

let loading: Promise<ReactPdf> | null = null;

function loadReactPdf(): Promise<ReactPdf> {
  loading ??= import('@react-pdf/renderer').then((pdf) => {
    const inter = (weight: string) => require.resolve(`inter-ui/Inter (web)/Inter-${weight}.woff`);
    pdf.Font.register({
      family: 'Inter',
      fonts: [
        { src: inter('Regular'), fontWeight: 400 },
        { src: inter('SemiBold'), fontWeight: 600 },
        { src: inter('Bold'), fontWeight: 700 },
      ],
    });
    pdf.Font.register({
      family: 'Fraunces',
      src: require.resolve('@fontsource/fraunces/files/fraunces-latin-600-normal.woff'),
      fontWeight: 600,
    });
    // Words like "Oluwaseun" shouldn't be hyphenated across lines.
    pdf.Font.registerHyphenationCallback((word) => [word]);
    return pdf;
  });
  return loading;
}

export async function renderReportPdf(snapshot: ReportSnapshot): Promise<Buffer> {
  const pdf = await loadReactPdf();
  return pdf.renderToBuffer(<ReportDocument pdf={pdf} s={snapshot} />);
}

const shortDate = (d: LocalDate | null) =>
  d ? formatLongDate(d).replace(/^(\d+) (\w{3})\w* \d{4}$/, '$1 $2') : '—';
const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-NG')} ${n === 1 ? one : many}`;

function ReportDocument({ pdf, s }: { pdf: ReactPdf; s: ReportSnapshot }): ReactElement {
  const { Document, Page, Text, View, StyleSheet } = pdf;
  const st = StyleSheet.create({
    page: {
      paddingTop: '12mm',
      paddingBottom: '18mm',
      paddingHorizontal: '12mm',
      fontFamily: BODY,
      fontSize: 10.5,
      color: C.ink,
      lineHeight: 1.35,
    },
    title: {
      fontFamily: DISPLAY,
      fontWeight: 600,
      fontSize: 19,
      color: C.greenDark,
      lineHeight: 1.2,
    },
    meta: { color: C.muted, marginTop: 4 },
    h2: {
      fontFamily: DISPLAY,
      fontWeight: 600,
      fontSize: 14,
      color: C.greenDark,
      marginTop: 18,
      marginBottom: 6,
    },
    headline: { fontSize: 13, fontWeight: 600, marginBottom: 8 },
    row: {
      flexDirection: 'row',
      borderBottomWidth: 0.75,
      borderBottomColor: C.line,
      paddingVertical: 4,
    },
    head: {
      flexDirection: 'row',
      borderBottomWidth: 1,
      borderBottomColor: C.ink,
      paddingBottom: 3,
      fontWeight: 600,
    },
    money: { textAlign: 'right', fontFeatureSettings: ['tnum'] },
    note: { color: C.muted },
    callout: {
      backgroundColor: C.amberBg,
      color: C.amberText,
      padding: 8,
      marginTop: 8,
      borderRadius: 3,
    },
    footer: {
      position: 'absolute',
      bottom: '8mm',
      left: '12mm',
      right: '12mm',
      flexDirection: 'row',
      justifyContent: 'space-between',
      fontSize: 8.5,
      color: C.muted,
    },
  });

  const Cell = ({
    w,
    right,
    children,
    style,
  }: {
    w: string;
    right?: boolean;
    children: ReactNode;
    style?: Style;
  }) => (
    <View style={{ width: w, paddingRight: 4 }}>
      <Text style={[right ? st.money : {}, style ?? {}]}>{children}</Text>
    </View>
  );

  const sum = s.summary;
  const maxOwed = Math.max(1, ...s.byClass.map((c) => c.owedKobo));
  const debtorCols = ['22%', '11%', '13%', '13%', '10%', '16%', '15%'];
  const confirmCols = ['11%', '14%', '31%', '17%', '27%'];
  const m = s.matching;
  // Sections 3 and 4 start their own pages. The long "who still owes" table repeats its header row on each page.
  const footer = (
    <View fixed style={st.footer}>
      <Text>
        Feewise · {s.schoolName} · Contains parents’ personal data. Share only with school staff.
      </Text>
      <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
    </View>
  );

  return (
    <Document
      title={`Fee Reconciliation Report: ${s.schoolName}, ${s.termLabel}`}
      author="Feewise"
      creator="Feewise"
      producer="Feewise"
      language="en-NG"
    >
      <Page size="A4" style={st.page}>
        {footer}

        <Text style={st.title}>
          Fee Reconciliation Report: {s.schoolName}, {s.termLabel}
        </Text>
        <Text style={st.meta}>
          As of {formatLongDate(s.asOf)}
          {s.statementPeriod
            ? ` · Bank statements from ${formatDateRange(s.statementPeriod.start, s.statementPeriod.end)}`
            : ' · No bank statements imported yet'}
        </Text>

        {/* 1. Summary */}
        <Text style={st.h2}>1. Summary</Text>
        <Text style={st.headline}>{s.headline}</Text>
        {(
          [
            [
              `Fees expected this term (${plural(sum.studentCount, 'student')})`,
              formatNaira(sum.expectedKobo),
            ],
            [`Collected (${formatPercent(sum.collectedBps)})`, formatNaira(sum.collectedKobo)],
            [`Still owed (${plural(sum.owingCount, 'student')})`, formatNaira(sum.owedKobo)],
            [
              'Paid in full · part paid · not paid yet',
              `${sum.paidInFullCount} · ${sum.partPaidCount} · ${sum.notPaidCount}`,
            ],
            [
              `Transfers waiting for confirmation (${sum.toConfirmCount})`,
              formatNaira(sum.toConfirmKobo),
            ],
          ] as const
        ).map(([label, value]) => (
          <View key={label} style={st.row} wrap={false}>
            <Cell w="70%">{label}</Cell>
            <Cell w="30%" right>
              {value}
            </Cell>
          </View>
        ))}
        {sum.toConfirmCount > 0 && (
          <Text style={st.callout}>
            {sum.couldReduceOwedKobo > 0
              ? `Confirming the ${plural(sum.toConfirmCount, 'waiting transfer')} could reduce what is still owed by up to ${formatNaira(sum.couldReduceOwedKobo)}.`
              : `${plural(sum.toConfirmCount, 'transfer')} still ${sum.toConfirmCount === 1 ? 'needs' : 'need'} a decision. They look unlikely to be school fees.`}
          </Text>
        )}

        {/* 2. Collection by class */}
        <Text style={st.h2}>2. Collection by class</Text>
        <Text style={[st.note, { marginBottom: 6 }]}>
          What each class still owes, largest first. The two classes owing the most are in red.
        </Text>
        {s.byClass.map((c) => (
          <View key={c.classId} style={[st.row, { alignItems: 'center' }]} wrap={false}>
            <Cell w="18%" style={c.highlight ? { fontWeight: 600 } : undefined}>
              {c.name}
            </Cell>
            <View style={{ width: '46%', paddingRight: 8 }}>
              <View
                style={{
                  height: 9,
                  width: `${Math.max(c.owedKobo > 0 ? 1.5 : 0, (c.owedKobo / maxOwed) * 100)}%`,
                  backgroundColor: c.highlight ? C.clay : C.barQuiet,
                  borderRadius: 2,
                }}
              />
            </View>
            <Cell w="18%" right>
              {formatNaira(c.owedKobo)}
            </Cell>
            <Cell w="18%" right style={{ color: C.muted }}>
              {formatPercent(c.collectedBps)} collected
            </Cell>
          </View>
        ))}
      </Page>

      <Page size="A4" style={st.page}>
        {footer}
        {/* 3. Who still owes */}
        <Text style={[st.h2, { marginTop: 0 }]}>3. Who still owes</Text>
        {s.debtors.length === 0 ? (
          <Text>Every student has paid in full.</Text>
        ) : (
          <>
            <Text style={[st.note, { marginBottom: 6 }]}>
              {plural(s.debtors.length, 'student')}, largest balance first. Phone numbers are partly
              hidden; the full list for class teachers is in the spreadsheet.
            </Text>
            <View style={st.head} fixed>
              {['Student', 'Class', 'Paid', 'Balance', 'Last paid', 'Parent’s phone', 'Note'].map(
                (h, i) => (
                  <Cell key={h} w={debtorCols[i]!} right={i === 2 || i === 3}>
                    {h}
                  </Cell>
                ),
              )}
            </View>
            {s.debtors.map((d) => (
              <View key={d.studentId} style={st.row} wrap={false}>
                <Cell w={debtorCols[0]!}>{d.name}</Cell>
                <Cell w={debtorCols[1]!}>{d.className}</Cell>
                <Cell w={debtorCols[2]!} right>
                  {formatNaira(d.paidKobo)}
                </Cell>
                <Cell w={debtorCols[3]!} right style={{ fontWeight: 600 }}>
                  {formatNaira(d.balanceKobo)}
                </Cell>
                <Cell w={debtorCols[4]!}>{shortDate(d.lastPaymentOn)}</Cell>
                <Cell w={debtorCols[5]!}>{d.phoneMasked ?? '—'}</Cell>
                <Cell w={debtorCols[6]!} style={st.note}>
                  {d.note ?? ''}
                </Cell>
              </View>
            ))}
          </>
        )}
      </Page>

      <Page size="A4" style={st.page}>
        {footer}
        {/* 4. Transfers to confirm */}
        <Text style={[st.h2, { marginTop: 0 }]}>4. Transfers to confirm</Text>
        {s.toConfirm.length === 0 ? (
          <Text>There are no transfers waiting for confirmation.</Text>
        ) : (
          <>
            <Text style={[st.note, { marginBottom: 6 }]}>
              Newest first. Nothing here has been applied to any student yet.
            </Text>
            <View style={st.head}>
              {['Date', 'Amount', 'Narration and sender', 'Likely match', 'What to check'].map(
                (h, i) => (
                  <Cell key={h} w={confirmCols[i]!} right={i === 1}>
                    {h}
                  </Cell>
                ),
              )}
            </View>
            {s.toConfirm.map((t) => (
              <View key={t.transferId} style={st.row} wrap={false}>
                <Cell w={confirmCols[0]!}>{shortDate(t.valueDate)}</Cell>
                <Cell w={confirmCols[1]!} right style={{ fontWeight: 600 }}>
                  {formatNaira(t.amountKobo, { kobo: t.amountKobo % 100 !== 0 })}
                </Cell>
                <View style={{ width: confirmCols[2]!, paddingRight: 4 }}>
                  <Text>{t.narration}</Text>
                  {t.sender && <Text style={st.note}>From {t.sender}</Text>}
                </View>
                <Cell w={confirmCols[3]!}>{t.likelyMatch ?? 'No clear match'}</Cell>
                <Cell w={confirmCols[4]!} style={{ color: C.amberText }}>
                  {t.whatToCheck}
                </Cell>
              </View>
            ))}
          </>
        )}

        {/* 5. How payments were matched */}
        <View wrap={false}>
          <Text style={st.h2}>5. How payments were matched</Text>
          <Text style={{ marginBottom: 6 }}>
            {m.matched} of {plural(m.credits, 'payment')} ({formatPercent(m.matchedBps)}) were
            matched to students.
            {m.viaRememberedPayer > 0
              ? ` ${m.viaRememberedPayer} ${m.viaRememberedPayer === 1 ? 'was' : 'were'} recognised from a remembered payer.`
              : ''}
          </Text>
          {(
            [
              ['Paid directly for one student', m.direct],
              ['Paid in instalments', m.instalment],
              ['One transfer for brothers and sisters', m.sibling],
              ['Waiting for confirmation', m.waiting],
              ['Not school fees, or sent twice', m.notFeeOrDuplicate],
            ] as const
          ).map(([label, n]) => (
            <View key={label} style={st.row}>
              <Cell w="75%">{label}</Cell>
              <Cell w="25%" right>
                {n.toLocaleString('en-NG')}
              </Cell>
            </View>
          ))}
        </View>

        {/* 6. Next steps */}
        <View wrap={false}>
          <Text style={st.h2}>6. Next steps</Text>
          {[
            s.nextSteps.toConfirmCount > 0
              ? `Confirm the ${plural(s.nextSteps.toConfirmCount, 'transfer')} waiting in Feewise, so every payment is counted.`
              : 'All transfers have been checked. Nothing is waiting for confirmation.',
            s.nextSteps.familiesToRemind > 0
              ? `Send a polite reminder to the ${plural(s.nextSteps.familiesToRemind, 'family', 'families')} who still owe. Feewise has a message ready for each one.`
              : 'No reminders are needed: every family has paid in full.',
            `The next report is due on ${formatLongDate(s.nextSteps.nextReportOn)}.`,
          ].map((line, i) => (
            <View key={i} style={{ flexDirection: 'row', marginBottom: 4 }}>
              <Text style={{ width: 14, color: C.green, fontWeight: 700 }}>{i + 1}.</Text>
              <Text style={{ flex: 1 }}>{line}</Text>
            </View>
          ))}
        </View>
      </Page>
    </Document>
  );
}
