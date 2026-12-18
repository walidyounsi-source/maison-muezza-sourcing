import {row,rows} from './db.js';
import {nextScheduledSlot,scheduledCapacity} from './operations.js';
import {now} from './domain.js';

const requiredMigrations=[
  '0001_initial.sql','0002_delivery.sql','0003_discovery.sql','0004_sessions.sql',
  '0005_notifications.sql','0006_files.sql','0007_tracking.sql','0008_workflow.sql','0009_push.sql',
  '0010_operations.sql','0011_opportunity_score.sql','0012_mailbox_folders.sql','0013_explicit_schedules.sql','0014_mail_composition.sql',
  '0015_followup_workflow.sql','0016_lot_discovery.sql','0017_supplier_assessments.sql','0018_notification_preferences.sql','0019_passkeys_and_sessions.sql',
];

export async function systemInformation(env,settings) {
  const hasJournal=await row(env,"SELECT name FROM sqlite_master WHERE type='table' AND name='d1_migrations'");
  const applied=hasJournal?await rows(env,'SELECT name,applied_at FROM d1_migrations ORDER BY id'):[];
  const pending=requiredMigrations.filter(name=>!applied.some(migration=>migration.name===name));
  const version=env.WORKER_VERSION;
  const commit=/^git-([a-f0-9]{40})$/.exec(version?.tag??'')?.[1]??null;
  const receipt=version?.id?await row(env,`SELECT created_at FROM audit_logs
    WHERE action='release.deployed' AND target=? ORDER BY created_at DESC LIMIT 1`,version.id):null;
  const recent=await rows(env,`SELECT kind,max(started_at) AS started_at FROM agent_runs
    WHERE kind IN ('Planifié','Gmail') GROUP BY kind`);
  const date=new Date(now());
  return {
    version:version?.id??null,commit,uploadedAt:version?.timestamp??null,deployedAt:receipt?.created_at??null,
    schema:applied.at(-1)?.name??null,applied,pending,journalAvailable:Boolean(hasJournal),
    automationPaused:Boolean(settings.automation_paused),simulation:Boolean(settings.simulation),
    nextSourcing:settings.automation_paused?null:nextScheduledSlot(date,settings.source_minutes,0,5,env.ENABLE_EXTRA_SOURCE_SLOTS==='1'),
    nextGmail:settings.automation_paused?null:nextScheduledSlot(date,settings.gmail_minutes,1,10,env.ENABLE_EXTRA_GMAIL_SLOTS==='1'),
    recent,capacity:scheduledCapacity(settings,env),
  };
}
