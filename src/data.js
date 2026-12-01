export const days = (n) => Math.floor(Date.now() / 1000) + 86400 * n;
const ms = (name, deliverable, share) => ({ name, deliverable, share });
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
      ms: [
        ms("Design prototype", "Interactive prototype", 20),
        ms("Core application", "Working MVP", 30),
        ms("Public release", "Documented public release", 50),
      ],
      tally: ["1.2", "0.3"],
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
        ms("Map prototype", "Publish the first route map", 50),
        ms("Public beta", "Release the accessible map", 50),
      ],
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
      st: "Funding ended",
      weight: "0.1",
      index: 0,
      ms: [
        ms("Set up the lab", "Photos of the equipped workspace", 40),
        ms("Run workshops", "Publish the workshop materials", 60),
      ],
    },
  ];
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
export const until = (v) => {
  const hours = Math.ceil((v * 1000 - Date.now()) / 3600000);
  return hours <= 0
    ? "Deadline reached"
    : hours > 24
      ? "Closes in " + Math.ceil(hours / 24) + " days"
      : "Closes in " + hours + " hours";
};
export function actionFor(c, account) {
  switch (c.st) {
    case "Funding":
      return ["pledge", "Pledge ETH"];
    case "Voting open":
      return Number(c.weight) > 0 && !c.voted
        ? ["vote", "Approve milestone"]
        : [];
    case "Funding ended":
      return Number(c.weight) > 0 ? ["claimRefund", "Claim refund"] : [];
    case "Cancelled":
      return Number(c.weight) > 0 && !c.claimed
        ? ["claimRemaining", "Claim remaining funds"]
        : [];
    case "Awaiting settlement":
      return ["settleFunding", "Settle funding"];
    case "Vote closed":
      return ["finalizeVote", "Finalize vote"];
    case "Overdue":
      return ["cancelOverdue", "Cancel overdue campaign"];
    case "Payout ready":
      return c.owner?.toLowerCase() === account?.toLowerCase()
        ? ["withdrawMilestone", "Withdraw milestone"]
        : [];
    case "In progress":
      return c.owner?.toLowerCase() === account?.toLowerCase()
        ? ["submitMilestone", "Submit milestone"]
        : [];
    default:
      return [];
  }
}
