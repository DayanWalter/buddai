import { sql } from "@/lib/db";

export type SystemBuddy = {
  id: string;
  name: string;
  icon: string | null;
  kind: "system";
};

export async function getSystemBuddy(): Promise<SystemBuddy> {
  const rows = await sql`
    SELECT id, name, icon, kind
    FROM buddies
    WHERE kind = 'system'
    ORDER BY created_at ASC
    LIMIT 1
  `;
  const row = rows[0];
  if (!row?.id) {
    throw new Error("no system buddy — run seed (1.3)");
  }
  return {
    id: String(row.id),
    name: String(row.name),
    icon: row.icon == null ? null : String(row.icon),
    kind: "system",
  };
}

export async function getSystemBuddyId(): Promise<string> {
  const buddy = await getSystemBuddy();
  return buddy.id;
}
