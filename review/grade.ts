export const GRADER_VERSION = 'grade-v1';

export type GradeName = 'win' | 'loss' | 'push' | 'void' | 'pending';

export type GradeInput = {
  market: 'moneyline' | 'spread' | 'total' | 'prop';
  marketKey?: string | null;
  side?: string | null;
  line?: number | null;
  teamScore?: number | null;
  opponentScore?: number | null;
  sport?: string | null;
  threeWay?: boolean;
  state: 'pre' | 'in' | 'post';
  completed: boolean;
  statusName: string;
  periods?: { home: number[]; away: number[] } | null;
  teamIsHome?: boolean | null;
  stat?: number | null;
  played?: boolean | null;
  finishPosition?: number | null;
  starterStatus?: 'finished' | 'dnf' | 'dsq' | 'dns' | null;
};

export type GradeOutput = {
  result: GradeName;
  actualValue: number | null;
  actualText: string | null;
};

const VOID_STATUS = /POSTPON|CANCEL|ABANDON|SUSPEND|STATUS_RAIN/;

export function gradeLeg(input: GradeInput): GradeOutput {
  const status = input.statusName.toUpperCase();
  if (input.market !== 'prop' && isFormula(input)) return gradeFormula(input, status);
  if (VOID_STATUS.test(status)) return { result: 'void', actualValue: null, actualText: input.statusName };
  if (input.state !== 'post' || !input.completed) return { result: 'pending', actualValue: null, actualText: null };
  if (input.market === 'prop') return gradeProp(input);
  const scores = regulationScores(input, status);
  if (scores === 'pending') return { result: 'pending', actualValue: null, actualText: null };
  return gradeScore(input, scores.team, scores.opponent);
}

function isFormula(input: GradeInput) {
  return (
    input.sport === 'Formula 1' ||
    input.marketKey === 'win' ||
    input.marketKey === 'top2' ||
    input.marketKey === 'podium'
  );
}

function gradeFormula(input: GradeInput, status: string): GradeOutput {
  if (VOID_STATUS.test(status) || /CANCEL/.test(status))
    return { result: 'void', actualValue: null, actualText: input.statusName };
  if (input.state !== 'post' || !input.completed) return { result: 'pending', actualValue: null, actualText: null };
  if (input.starterStatus === 'dns') return { result: 'void', actualValue: null, actualText: 'DNS' };
  if (input.starterStatus === 'dnf' || input.starterStatus === 'dsq') {
    return { result: 'loss', actualValue: null, actualText: input.starterStatus.toUpperCase() };
  }
  const need = input.marketKey === 'win' ? 1 : input.marketKey === 'top2' ? 2 : input.marketKey === 'podium' ? 3 : null;
  if (need == null || input.finishPosition == null) return { result: 'pending', actualValue: null, actualText: null };
  const won = input.finishPosition <= need;
  return {
    result: won ? 'win' : 'loss',
    actualValue: input.finishPosition,
    actualText: `P${input.finishPosition}`,
  };
}

function regulationScores(input: GradeInput, status: string): { team: number; opponent: number } | 'pending' {
  const periods = input.periods;
  const extraTime = input.threeWay === true && /AET|EXTRA|STATUS_FINAL_ET/.test(status);
  const penalties = input.threeWay === true && /STATUS_FINAL_PEN|PENALT/.test(status);
  const longPeriods = Boolean(periods && (periods.home.length > 2 || periods.away.length > 2) && input.threeWay);
  const extra = extraTime || penalties || longPeriods;
  if (extra) {
    if (!periods || periods.home.length < 2 || periods.away.length < 2) return 'pending';
    const home = (periods.home[0] ?? 0) + (periods.home[1] ?? 0);
    const away = (periods.away[0] ?? 0) + (periods.away[1] ?? 0);
    if (input.teamIsHome == null) return 'pending';
    return input.teamIsHome ? { team: home, opponent: away } : { team: away, opponent: home };
  }
  if (input.teamScore == null || input.opponentScore == null) return 'pending';
  return { team: input.teamScore, opponent: input.opponentScore };
}

function gradeScore(input: GradeInput, team: number, opponent: number): GradeOutput {
  const text = `${team}–${opponent}`;
  if (input.market === 'moneyline') {
    if (input.threeWay) {
      if (team > opponent) return { result: 'win', actualValue: team - opponent, actualText: text };
      return { result: 'loss', actualValue: team - opponent, actualText: text };
    }
    if (team > opponent) return { result: 'win', actualValue: team - opponent, actualText: text };
    if (team < opponent) return { result: 'loss', actualValue: team - opponent, actualText: text };
    return { result: 'push', actualValue: 0, actualText: text };
  }
  if (input.market === 'spread') {
    if (input.line == null) return { result: 'pending', actualValue: null, actualText: text };
    const margin = team + input.line - opponent;
    const result = margin > 0 ? 'win' : margin < 0 ? 'loss' : 'push';
    return { result, actualValue: margin, actualText: text };
  }
  if (input.line == null || (input.side !== 'Over' && input.side !== 'Under')) {
    return { result: 'pending', actualValue: null, actualText: text };
  }
  const total = team + opponent;
  const over = input.side === 'Over';
  const result = total === input.line ? 'push' : (over ? total > input.line : total < input.line) ? 'win' : 'loss';
  return { result, actualValue: total, actualText: String(total) };
}

function gradeProp(input: GradeInput): GradeOutput {
  if (input.played === false) return { result: 'void', actualValue: null, actualText: 'DNP' };
  if (input.stat == null || input.played == null) return { result: 'pending', actualValue: null, actualText: null };
  const stat = input.stat;
  if (input.side === 'Yes') {
    return { result: stat >= 1 ? 'win' : 'loss', actualValue: stat, actualText: String(stat) };
  }
  if (input.line == null || (input.side !== 'Over' && input.side !== 'Under')) {
    return { result: 'pending', actualValue: stat, actualText: String(stat) };
  }
  if (stat === input.line) return { result: 'push', actualValue: stat, actualText: String(stat) };
  const over = input.side === 'Over';
  const won = over ? stat > input.line : stat < input.line;
  return { result: won ? 'win' : 'loss', actualValue: stat, actualText: String(stat) };
}
