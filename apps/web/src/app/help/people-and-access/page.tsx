import { ACCESS_CASES, PEOPLE_KINDS, PEOPLE_STATES, ROLE_TABLE, VOTE_VISIBILITY } from "@/components/help-content";
import { HelpCallout, HelpList, HelpPage, HelpReference, HelpSection, HelpTable, HelpWhere } from "@/components/help/help-ui";

export const metadata = {
  title: "People, roles and access · Help · Product Velocity",
  description: "Participants, people not invited yet and members: what each can see and do, the roles and the Approver permission, and common cases.",
};

export default function PeopleAndAccessHelp() {
  return (
    <HelpPage
      current="people-and-access"
      title="People, roles and access"
      intro="Three kinds of people appear in Product Velocity: participants who vote, people your team has named but not invited, and members who have an account. This page says what each one can see and do, what the roles allow, and how to handle the common cases."
      toc={[
        { id: "kinds", label: "Three kinds of people" },
        { id: "roles", label: "Roles and approval" },
        { id: "states", label: "How a person moves" },
        { id: "votes", label: "What a vote shows" },
        { id: "names", label: "Names and greetings" },
        { id: "company-address", label: "An address your company manages" },
        { id: "locked-out", label: "Somebody is locked out" },
        { id: "cases", label: "Use-cases" },
        { id: "claude", label: "Claude and other assistants" },
      ]}
    >
      <HelpSection id="kinds" title="Three kinds of people">
        <p>Only members have an account and can open the workspace. The other two are never given access by being named or by voting.</p>
        <HelpTable caption="Participants, people not invited yet, and members" table={PEOPLE_KINDS} />
        <HelpCallout title="Naming someone is not inviting them">
          A name on an initiative is only a name. It counts in reports and filters from the first day, and nothing is sent to the person until an admin invites them. When they join with the same email, every initiative that names them keeps naming them.
        </HelpCallout>
        <HelpWhere>Members, under “Not invited yet” (admins). A Creator or an admin can add a person from any person field: type a name, and an email if you have one, and choose Add.</HelpWhere>
      </HelpSection>

      <HelpSection id="roles" title="Roles and approval">
        <p>A member has one role in each workspace. Approval is a separate permission, so a Creator can be an Approver without being an Admin.</p>
        <HelpTable caption="What each role can and cannot do" table={ROLE_TABLE} />
        <HelpList
          items={[
            "Everybody sees People in the account menu: who is here, their role and who approves. Members, with addresses and statuses, is for admins, and so is Initiative Groups.",
            "Roles are set by an admin in Members and change at once; there is nothing to sign out of.",
            "Anyone can be paused or revoked without losing what they created.",
            "Platform staff are not members. They can enter a workspace on purpose to give support and to recover data or access, and they can change people and roles there. What they do is recorded by Product Velocity, not shown in your audit log. They can never approve a gate, send as you, or read your integration secrets.",
          ]}
        />
        <HelpReference slug="lifecycle">Lifecycle and decision gates: who decides each gate</HelpReference>
      </HelpSection>

      <HelpSection id="states" title="How a person moves">
        <p>Colleagues can also join by themselves. Whoever signs up with an address at one of the workspace&rsquo;s email domains gets an email with a link and a code, confirms the address, and joins as a Viewer, or waits for an admin if the workspace is set that way. A domain works only while an active admin has a confirmed address there.</p>
        <HelpTable caption="The states of a person, and what moves them on" table={PEOPLE_STATES} />
        <p>Inviting never changes anyone&rsquo;s role by accident: an invitation to someone who is already a member is refused, and an invitation always wins over joining by company domain.</p>
      </HelpSection>

      <HelpSection id="votes" title="What a vote shows each kind of person">
        <p>An alignment vote asks people for their view without making them members. Votes are anonymous to everyone except through one logged action, and participants stay separate from the people list: nothing links a participant to a person or a member.</p>
        <HelpTable caption="Who sees what in an alignment vote" table={VOTE_VISIBILITY} />
        <p>When an admin builds an invitation list from the people list, the name and email are copied into the vote and no link is kept.</p>
        <HelpReference slug="alignment">Alignment: small groups and large groups</HelpReference>
      </HelpSection>

      <HelpSection id="names" title="Names and greetings">
        <p>Emails from Product Velocity greet people by first name (“Hi Jane,”) and say “Hi there,” when no first name is known. This is how the names are kept.</p>
        <HelpList
          items={[
            "A member's first and last name are their own: they enter them when they join (About you) or later on their Account page. Admins cannot rename a member. Members shows both in their own columns, and says “missing” where there is no first name.",
            "For a person not invited yet, type a first name (required) and a last name (optional) in Members. Typing “Jane Doe” in a person field splits at the first space (Jane, Doe), and “Doe, Jane” is read as Last, First. A name that does not split that way, such as “Mary Ann Smith”, can be corrected with Edit.",
            "A single name is kept as a first name only. A name is never worked out from an email address: “j.smith@…” says nothing about what someone is called.",
            "When someone you named joins, their About you step starts with the names you typed, and what they write themselves is used from then on.",
            "In a drop-down a person appears as “Name, email”, so two people with the same name can be told apart. Cells, cards and reports show the name only.",
          ]}
        />
      </HelpSection>

      <HelpSection id="strong-sign-in" title="Who needs a strong sign-in">
        <p>A strong sign-in is a passkey, or an authenticator app that gives a code. Either one is enough.</p>
        <HelpList
          items={[
            "Admins and approvers always need one. They get 14 days after becoming one, and see the date at the top of the app.",
            "An admin can require it for everybody under Workspace settings, General & access, Sign-in security. Everybody then gets 14 days, and so does anyone who joins later.",
            "After the 14 days you are asked to add one before you go on. Your account and your work stay as they are.",
            "Signing in with Google or GitHub is not enough by itself, unless your admin accepts it in the same settings.",
            "One account opens all your workspaces, so the strictest workspace decides.",
            "Do you use a passkey without an authenticator app? Make recovery codes under Account, Sign-in & security, in case you lose the device.",
          ]}
        />
        <HelpWhere>Your account menu, then Account, Sign-in &amp; security.</HelpWhere>
      </HelpSection>

      <HelpSection id="stay-signed-in" title="How long you stay signed in">
        <HelpList
          items={[
            "You stay signed in on a browser you use. After 30 days without use, it is signed out.",
            "A few changes need a sign-in from the last 12 hours: changing a role or the Approver permission, inviting an admin or approver, connecting or disconnecting GitHub, Jira or Confluence, and changing the workspace’s sign-in rules.",
            "If yours is older, we ask you to confirm it is you: use your passkey, enter the code from your app, or sign in again. You come back to the same page and make the change there.",
            "Approving a gate never asks for this. AI assistants stay connected until you remove them.",
          ]}
        />
      </HelpSection>

      <HelpSection id="quicker-sign-in" title="Signing in quicker with a passkey">
        <p>A passkey lets you sign in with your face, fingerprint or PIN. No password, and no two-factor code.</p>
        <HelpList
          items={[
            "After you sign in another way, we offer to add one. Choose “Add a passkey” only on a device that is yours. “Not now” hides the offer for 30 days; after a second “Not now” we stop asking.",
            "On a device that has a passkey, “Sign in with a passkey” is the first button on the sign-in page.",
            "“Last used” marks the way you signed in on this browser before. It is kept in the browser only and holds no name or address.",
          ]}
        />
        <HelpWhere>Your account menu, then Account, Sign-in &amp; security, to add or remove passkeys at any time.</HelpWhere>
      </HelpSection>

      <HelpSection id="already-an-account" title="You sign up and we say you already have an account">
        <HelpList
          items={[
            "Your address already has an account, so we email you that instead of a code. No new account is made and the password you typed is not saved.",
            "Sign in the way you did before, or choose “Email me a sign-in link or code” on the sign-in page.",
            "We send this email at most once in 12 hours. If nobody you know tried to sign up, you can ignore it.",
          ]}
        />
      </HelpSection>

      <HelpSection id="company-address" title="An address your company manages">
        <p>If you are not an admin and you sign in with an address at your workspace’s authorized domain, the workspace manages that address.</p>
        <HelpList
          items={[
            "You cannot change it yourself. Ask an admin: in Members they choose “Allow address change” under your address. You then have 7 days to change it once, on your Account page.",
            "Only another address at the company’s domain also signs you in. A private address can still get your notifications.",
            "You cannot start another workspace with it. The company’s admins decide about that.",
            "Everybody else can change their own address. We send a link to the new address and tell the old one.",
            "Every change is in the audit log of your workspaces.",
          ]}
        />
        <HelpWhere>Your account menu, then Account, Sign-in &amp; security.</HelpWhere>
      </HelpSection>

      <HelpSection id="locked-out" title="Somebody lost their phone or passkey and is locked out">
        <p>If your account needs an app or a passkey and the device is gone, there are two ways back in.</p>
        <HelpList
          items={[
            "Use a recovery code: on the page that asks for your code or passkey, choose “Use a recovery code”. One code lets you in once. Then add an app or a passkey on your new device and make new codes.",
            "No codes: ask an admin of your workspace. In Members, the Two-factor column has Reset. The admin should call you first, because anybody can write an email in your name.",
            "“Reset by support” means the account also opens something outside this workspace. Then only Product Velocity support can reset it.",
            "A reset signs the person out everywhere, AI assistants included, and we email them about it.",
          ]}
        />
        <HelpWhere>Your account menu, then Account, Sign-in &amp; security, to make or replace your recovery codes. They are shown only once.</HelpWhere>
      </HelpSection>

      <HelpSection id="cases" title="Use-cases">
        <HelpTable caption="Common cases, and what to do" table={ACCESS_CASES} />
      </HelpSection>

      <HelpSection id="claude" title="Claude and other assistants">
        <HelpList
          items={[
            "An assistant works as the signed-in person, with that person's role. A Viewer's assistant can read; a Creator's can also change initiatives.",
            "It can set a person field to someone on the list, including someone not invited yet. It cannot add a person or send an invitation.",
            "It never decides a gate or moves a phase. It can prepare the gate pack for the person who decides.",
            "Everything it writes is audited with who, when, which assistant and which model.",
          ]}
        />
        <HelpReference slug="ai-setup">Connect an AI assistant</HelpReference>
      </HelpSection>
    </HelpPage>
  );
}
