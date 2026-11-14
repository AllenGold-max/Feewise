import {
  formatNaira,
  lagosToday,
  MANUAL_CHANNELS,
  parseNairaToKobo,
  recordPaymentSchema,
  sumKobo,
  type Kobo,
  type StudentListItem,
} from '@feewise/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { useRecordManualPayment, useStudents } from '../lib/api';
import { Card, ErrorMessage } from './ui';

type SelectedStudent = Pick<StudentListItem, 'id' | 'fullName' | 'className'> & {
  amount: string;
};

const CHANNEL_LABEL: Record<(typeof MANUAL_CHANNELS)[number], string> = {
  CASH: 'Cash',
  POS: 'POS',
  OTHER: 'Other',
};

export function ManualPaymentForm({
  slug,
  onCancel,
  onSaved,
}: {
  slug: string;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [channel, setChannel] = useState<(typeof MANUAL_CHANNELS)[number]>('CASH');
  const [receivedOn, setReceivedOn] = useState<string>(lagosToday());
  const [payerName, setPayerName] = useState('');
  const [reference, setReference] = useState('');
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<SelectedStudent[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const students = useStudents(slug, { search, classCode: '', page: 1 });
  const savePayment = useRecordManualPayment(slug);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchDraft.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchDraft]);

  const addStudent = (student: StudentListItem) => {
    setSelected((current) =>
      current.some((item) => item.id === student.id)
        ? current
        : [
            ...current,
            {
              id: student.id,
              fullName: student.fullName,
              className: student.className,
              amount: '',
            },
          ],
    );
    setSearchDraft('');
    setSearch('');
    setProblem(null);
  };

  const changeAmount = (studentId: string, amount: string) => {
    setSelected((current) =>
      current.map((student) => (student.id === studentId ? { ...student, amount } : student)),
    );
  };

  const removeStudent = (studentId: string) => {
    setSelected((current) => current.filter((student) => student.id !== studentId));
  };

  const totalKobo = sumKobo(
    selected.flatMap((student) => {
      const amount = parseNairaToKobo(student.amount);
      return amount !== null && amount > 0 ? [amount] : [];
    }),
  );

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProblem(null);

    const amounts = selected.map((student) => parseNairaToKobo(student.amount));
    if (amounts.some((amount) => amount === null || amount <= 0)) {
      setProblem('Enter a valid amount above zero for each child.');
      return;
    }
    const allocations: Array<{ studentId: string; amountKobo: Kobo }> = [];
    for (const [index, student] of selected.entries()) {
      const amountKobo = amounts[index];
      if (amountKobo === null || amountKobo === undefined) {
        setProblem('Enter a valid amount above zero for each child.');
        return;
      }
      allocations.push({ studentId: student.id, amountKobo });
    }

    const result = recordPaymentSchema.safeParse({
      channel,
      receivedOn,
      payerName,
      reference,
      allocations,
    });
    if (!result.success) {
      setProblem(result.error.issues[0]?.message ?? 'Check the payment details and try again.');
      return;
    }

    savePayment.mutate(result.data, { onSuccess: onSaved });
  };

  const matches = students.data?.items.filter(
    (student) => !selected.some((item) => item.id === student.id),
  );

  return (
    <Card className="mb-6">
      <h2 className="text-xl font-semibold">Record a payment</h2>
      <p className="mt-1 text-fw-muted">
        Use this for money received by the school that isn’t on a bank statement. It will be applied
        to the selected students.
      </p>

      <form className="mt-5 flex flex-col gap-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="font-medium">How was it paid?</span>
            <select
              value={channel}
              onChange={(event) => {
                const next = MANUAL_CHANNELS.find((method) => method === event.target.value);
                if (next) setChannel(next);
              }}
              className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3"
            >
              {MANUAL_CHANNELS.map((method) => (
                <option key={method} value={method}>
                  {CHANNEL_LABEL[method]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Date received</span>
            <input
              type="date"
              value={receivedOn}
              onChange={(event) => setReceivedOn(event.target.value)}
              className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3"
              required
            />
          </label>
        </div>

        <div>
          <label htmlFor="manual-student-search" className="font-medium">
            Add the student or students this payment is for
          </label>
          <input
            id="manual-student-search"
            type="search"
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            placeholder="Search by student name or ID"
            className="mt-1 min-h-11 w-full rounded-xl border border-fw-line bg-fw-surface px-3"
          />
          <p className="mt-1 text-sm text-fw-muted">Type at least two letters or numbers.</p>
          {search.trim().length >= 2 ? (
            <div className="mt-2">
              {students.error ? (
                <ErrorMessage error={students.error} />
              ) : students.isFetching ? (
                <p className="text-fw-muted" role="status">
                  Searching students…
                </p>
              ) : matches?.length ? (
                <ul className="max-h-52 overflow-y-auto rounded-xl border border-fw-line">
                  {matches.map((student) => (
                    <li key={student.id}>
                      <button
                        type="button"
                        onClick={() => addStudent(student)}
                        className="min-h-11 w-full px-3 py-2 text-left hover:bg-fw-cream"
                      >
                        <span className="font-medium">{student.fullName}</span>
                        <span className="ml-2 text-fw-muted">{student.className}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-fw-muted">No students match that search.</p>
              )}
            </div>
          ) : null}
        </div>

        {selected.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {selected.map((student) => (
              <li
                key={student.id}
                className="grid gap-3 rounded-xl border border-fw-line p-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end"
              >
                <p className="font-medium">
                  {student.fullName}
                  <span className="ml-2 font-normal text-fw-muted">{student.className}</span>
                </p>
                <label className="flex flex-col gap-1">
                  <span className="text-sm font-medium">Amount (₦)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={student.amount}
                    onChange={(event) => changeAmount(student.id, event.target.value)}
                    placeholder="e.g. 25,000.00"
                    className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3"
                    required
                  />
                </label>
                <button
                  type="button"
                  onClick={() => removeStudent(student.id)}
                  className="min-h-11 px-2 text-left font-semibold text-fw-green-700"
                  aria-label={`Remove ${student.fullName}`}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="font-medium">Who paid? (optional)</span>
            <input
              value={payerName}
              onChange={(event) => setPayerName(event.target.value)}
              maxLength={120}
              className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Receipt or POS reference (optional)</span>
            <input
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              maxLength={60}
              className="min-h-11 rounded-xl border border-fw-line bg-fw-surface px-3"
            />
          </label>
        </div>

        <p className="font-semibold">Total: {formatNaira(totalKobo)}</p>
        {problem ? (
          <p role="alert" className="text-fw-clay">
            {problem}
          </p>
        ) : null}
        {savePayment.error ? <ErrorMessage error={savePayment.error} /> : null}

        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={savePayment.isPending}
            className="min-h-11 rounded-xl bg-fw-green-700 px-5 font-semibold text-white hover:bg-fw-green-900 disabled:opacity-60"
          >
            {savePayment.isPending ? 'Saving payment…' : 'Save payment'}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 rounded-xl border border-fw-line px-5 font-semibold text-fw-green-700"
          >
            Cancel
          </button>
        </div>
      </form>
    </Card>
  );
}
