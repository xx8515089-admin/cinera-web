import { Head } from "./UI";

// Flutter uses this design preview until account achievements are available.
const awards = [
  ["first_episode", "First Episode", "Watch your first episode"],
  ["binge_watcher", "Binge Watcher", "Watch 3 episodes in a row"],
  ["season_complete", "Season Complete", "Finish an entire series"],
  ["seven_day_streak", "Seven-Day Streak", "Watch for 7 days"],
  ["heart_collector", "Heart Collector", "Save 10 favorite series"],
  ["story_veteran", "Story Veteran", "Finish 10 series"],
];
const saved = 10, goal = 25;

export default function Achievements() {
  return <section className="achievements">
    <Head title="Achievements" />
    <div className="achievementContent">
      <h2>Your progress</h2>
      <div className="achievementCard">
        <img src="/images/achievement_progress.png" alt="" />
        <div><strong>{awards.length} badges earned</strong><p>Keep the stories going.</p></div>
      </div>
      <div className="awardHeading"><h2>Awards</h2><p>{awards.length} of 24 unlocked</p></div>
      <ul className="awardGrid">{awards.map(([art, title, description]) =>
        <li key={art}>
          <img src={"/images/achievement_" + art + ".png"} alt={art === "heart_collector" ? "New award" : ""} />
          <strong>{title}</strong><p>{description}</p>
        </li>)}</ul>
      <h2>Next milestone</h2>
      <div className="achievementCard">
        <img src="/images/achievement_milestone.png" alt="" />
        <div><div className="milestoneCount"><strong>Save {goal} series</strong><span>{saved} / {goal}</span></div>
          <progress aria-label="Series saved" max={goal} value={saved} />
        </div>
      </div>
    </div>
  </section>;
}
