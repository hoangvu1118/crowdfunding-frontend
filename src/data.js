import { parseEther, formatEther } from "ethers";
// Seconds between the chain's clock and this computer's. Statuses come from the
// chain, so countdowns must use the same clock or the two disagree.
let clockOffset = 0;
export const setChainClock = (chainNow) => {
  clockOffset = Number(chainNow) - Math.floor(Date.now() / 1000);
};
// The demo workspace can skip ahead in time to reach the next step.
export const setClockOffset = (seconds) => {
  clockOffset = seconds;
};
export const nowSeconds = () => Math.floor(Date.now() / 1000) + clockOffset;
export const days = (n) => Math.floor(Date.now() / 1000) + 86400 * n;
export const VOTING_DAYS = 3;
export const REDO_DAYS = 7;
// After an approval the creator always has at least this long for the next milestone.
export const NEXT_DAYS = 7;
const ms = (name, deliverable, share, due) => ({ name, deliverable, share, due });
export function examples() {
  return [
    {
      id: 1,
      name: "Student Productivity App",
      desc: "An open-source planner that helps students organise coursework and study together.",
      art: 0,
      goal: "10",
      raised: "10",
      released: "2",
      remaining: "8",
      st: "Voting open",
      weight: "0.4",
      index: 1,
      close: days(2),
      deadline: days(-20),
      ms: [
        ms("Design prototype", "Interactive prototype", 20, days(-10)),
        ms("Core application", "Working MVP", 30, days(12)),
        ms("Public release", "Documented public release", 50, days(40)),
      ],
      tally: ["2.8", "0.3"],
      pending: "0",
      rejections: 0,
    },
    {
      id: 2,
      name: "Open Transit Map",
      desc: "A community-built map of local transit routes and accessible stops.",
      art: 1,
      goal: "2",
      raised: "1.4",
      released: "0",
      remaining: "1.4",
      st: "Funding",
      deadline: days(3),
      weight: "0",
      index: 0,
      ms: [
        ms("Map prototype", "Publish the first route map", 50, days(20)),
        ms("Public beta", "Release the accessible map", 50, days(45)),
      ],
      pending: "0",
      rejections: 0,
    },
    {
      id: 3,
      name: "Campus Repair Lab",
      desc: "A student-run space to repair and reuse equipment.",
      art: 2,
      goal: "1.5",
      raised: "0.6",
      released: "0",
      remaining: "0.6",
      st: "Goal missed",
      deadline: days(-2),
      weight: "0.1",
      index: 0,
      ms: [
        ms("Set up the lab", "Photos of the equipped workspace", 40, days(20)),
        ms("Run workshops", "Publish the workshop materials", 60, days(40)),
      ],
      pending: "0",
      rejections: 0,
    },
  ];
}
// Fills in the figures the live reader computes, for demo rows.
export function withDerived(c) {
  const raised = parseEther(c.raised),
    released = parseEther(c.released),
    weight = parseEther(c.weight),
    tally = (c.tally || ["0", "0"]).map((v) => parseEther(v)),
    quorum = (raised / 10n) * 3n + ((raised % 10n) * 3n + 9n) / 10n,
    turnout = tally[0] + tally[1];
  const now = nowSeconds(),
    due = c.ms[c.index]?.due;
  // Demo campaigns move on with the clock the same way live ones do.
  const st =
    c.st === "Funding" && now >= c.deadline
      ? "Awaiting settlement"
      : c.st === "Voting open" && now >= c.close
        ? "Vote closed"
        : ["In progress", "Redo requested"].includes(c.st) && due && now >= due
          ? "Overdue"
          : c.st;
  return {
    ...c,
    st,
    goalMet: raised >= parseEther(c.goal),
    tally: tally.map((v) => formatEther(v).replace(/\.0$/, "")),
    turnout: formatEther(turnout).replace(/\.0$/, ""),
    quorum: formatEther(quorum).replace(/\.0$/, ""),
    passing: turnout >= quorum && tally[0] > tally[1],
    share:
      raised > 0n
        ? formatEther((weight * (raised - released)) / raised).replace(/\.0$/, "")
        : "0",
    ms: c.ms.map((m) => ({
      ...m,
      amount: formatEther((raised * BigInt(Math.round(m.share * 100))) / 10000n).replace(/\.0$/, ""),
    })),
  };
}
const add = (a, b) => formatEther(parseEther(a) + parseEther(b)).replace(/\.0$/, "");
const sub = (a, b) => formatEther(parseEther(a) - parseEther(b)).replace(/\.0$/, "");
// What each action does to a demo campaign, following the contract's rules.
export function demoApply(c, method, { yes, value } = {}) {
  const now = nowSeconds();
  switch (method) {
    case "pledge": {
      const v = formatEther(value);
      return { ...c, weight: add(c.weight, v), raised: add(c.raised, v), remaining: add(c.remaining, v) };
    }
    case "settleFunding":
      return { ...c, st: parseEther(c.raised) >= parseEther(c.goal) ? "In progress" : "Goal missed" };
    case "claimRefund":
      return { ...c, weight: "0", refunded: true };
    case "submitMilestone":
      return { ...c, st: "Voting open", close: now + VOTING_DAYS * 86400, tally: ["0", "0"], voted: false };
    case "vote": {
      const t = [...c.tally];
      t[yes ? 0 : 1] = add(t[yes ? 0 : 1], c.weight);
      return { ...c, voted: true, tally: t };
    }
    case "finalizeVote": {
      const d = withDerived(c);
      if (d.passing) {
        const last = c.index + 1 === c.ms.length,
          amount = last ? c.remaining : d.ms[c.index].amount,
          // The next milestone gets at least NEXT_DAYS; later ones move by the same amount.
          shift = last ? 0 : Math.max(0, now + NEXT_DAYS * 86400 - c.ms[c.index + 1].due);
        return {
          ...c,
          extended: c.extended || shift > 0,
          ms: c.ms.map((m, i) => (i > c.index ? { ...m, due: m.due + shift } : m)),
          st: last ? "Completed" : "In progress",
          index: c.index + 1,
          released: add(c.released, amount),
          remaining: sub(c.remaining, amount),
          pending: add(c.pending || "0", amount),
          rejections: 0,
          close: 0,
          voted: false,
        };
      }
      if (c.rejections >= 1) return { ...c, st: "Cancelled", rejections: 2, close: 0 };
      // First rejection: the creator gets at least REDO_DAYS to resubmit, and
      // every later due date moves by the same amount.
      const shift = Math.max(0, now + REDO_DAYS * 86400 - c.ms[c.index].due);
      return {
        ...c,
        st: "Redo requested",
        rejections: 1,
        close: 0,
        voted: false,
        extended: c.extended || shift > 0,
        ms: c.ms.map((m, i) => (i >= c.index ? { ...m, due: m.due + shift } : m)),
      };
    }
    case "withdrawMilestone":
      return { ...c, pending: "0" };
    case "cancelOverdue":
      return { ...c, st: "Cancelled" };
    case "claimRemaining":
      return { ...c, claimed: true };
    default:
      return c;
  }
}
export const blankMilestone = () => ({
  name: "",
  deliverable: "",
  share: "",
  due: "",
});
export const blankForm = () => ({
  name: "",
  desc: "",
  goal: "",
  deadline: "",
  ms: [blankMilestone()],
});
export function route() {
  return location.hash.slice(1) || "explore";
}
export const go = (v) => {
  location.hash = v;
};
export const time = (v) =>
  new Date(v * 1000).toLocaleString([], {
    dateStyle: "medium",
    timeStyle: "short",
  });
export const until = (v, verb = "Closes") => {
  const hours = Math.ceil((v - nowSeconds()) / 3600);
  return hours <= 0
    ? "Deadline reached"
    : hours > 24
      ? verb + " in " + Math.ceil(hours / 24) + " days"
      : verb + " in " + hours + (hours === 1 ? " hour" : " hours");
};
const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
// The main action for this account. In the demo the viewer plays both roles.
export function actionFor(c, account, demo) {
  const creator = demo || same(c.owner, account),
    backer = Number(c.weight) > 0;
  switch (c.st) {
    case "Funding":
      return demo || !creator ? ["pledge", "Pledge ETH"] : [];
    case "Awaiting settlement":
      return ["settleFunding", "Settle funding"];
    case "Goal missed":
      return backer ? ["claimRefund", "Claim refund"] : [];
    case "Voting open":
      return backer && !c.voted ? ["vote", "Approve milestone"] : [];
    case "Vote closed":
      return ["finalizeVote", "Finalize vote"];
    case "Overdue":
      return ["cancelOverdue", "Cancel campaign"];
    case "In progress":
    case "Redo requested":
      return creator ? ["submitMilestone", "Submit milestone " + (c.index + 1)] : [];
    case "Cancelled":
      return backer && !c.claimed ? ["claimRemaining", "Claim " + c.share + " ETH"] : [];
    default:
      return [];
  }
}
// Approved payouts wait here until the creator collects them, in any state.
export const canWithdraw = (c, account, demo) =>
  (demo || same(c.owner, account)) && Number(c.pending || 0) > 0;
