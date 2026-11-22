# Firebase Studio Auth Gate & Customer Database Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement a production-grade Studio Auth Gate using Firebase Auth, persist customer accounts and export metrics in Cloud Firestore (`users/{uid}`), and synchronize the Admin Console and backend API with real-time customer data.

**Architecture:** 
1. `firestore.rules` updated via `firestore-rules-author` specialist subagent to authorize user profiles with role, status, export metrics, and admin collections.
2. Firebase customer data layer in `firebase.ts` with atomic export counting (`incrementUserExportCount`), role/status updating, and live user querying.
3. Intent-preserving Auth Gate in `App.tsx` and `LandingPage.tsx` that prompts unauthenticated visitors to sign in before entering Slicer or Video Studio and automatically resumes their workflow upon login.
4. Live Admin Console in `AdminPanelModal.tsx` linked directly to Firestore and Port 3002 backend for user role upgrades, account suspensions, and live metric aggregation.

**Tech Stack:** React 18, TypeScript, Firebase Auth, Cloud Firestore, Express.js (Port 3002), Vite, Tailwind CSS.

**Spec:** Approved Design Document in conversation turn (Firebase Approach A).

---

## Global Constraints

- **Security Rules Specialist Mandate:** All modifications to `firestore.rules` MUST be delegated to the `firestore-rules-author` subagent.
- **Privacy Standard:** Zero exposure of personal emails, admin identities, or sensitive credentials anywhere in the UI or codebase.
- **Data Boundary:** Image and video binary files are NEVER sent to Firestore or external servers; 100% of pixel and video rendering remains in local RAM/Canvas.
- **Color Palette:** Strictly Studio Linen (`#F7F6F2`), Deep Obsidian (`#0B0E14`), Cadmium Amber (`#E05D26`), Slate Muted (`#64748B`). Zero purple/violet styling.

---

## Review Focus

1. Unauthenticated users clicking "Open Studio" or dropping an image must see the Auth Modal, and their pending file/preset must load automatically after login.
2. Suspended users (`status: 'suspended'`) must be blocked from accessing the studio canvas.
3. Every ZIP, PDF, or MP4 export must atomically increment the customer's `totalExports` in Firestore.
4. Admin Console must accurately list real registered Firestore users and reflect role/status changes immediately.
5. All Firestore security rules must strictly enforce owner-only read/write for regular users and reject unauthorized field mutations.

---

## Tasks

### Task 1: Update Cloud Firestore Security Rules (Delegated to `firestore-rules-author`)
**Files:**
- Modify: `split-pro/firestore.rules`
- Agent: `firestore-rules-author`

**Steps:**
- [ ] Invoke `firestore-rules-author` subagent with specific instructions to update `firestore.rules` to:
  - Allow user profile fields: `uid`, `email`, `displayName`, `photoURL`, `role`, `status`, `totalExports`, `lastLoginAt`, `lastActiveAt`, `createdAt`.
  - Enforce that standard users cannot alter their own `role` or `status` directly.
  - Allow read/write to `admin_tokens` and `admin_config` for authorized admin access.
  - Validate that subcollections `presets` and `exports` remain owner-only.
- [ ] Verify subagent execution and review generated `firestore.rules`.
- [ ] Commit changes.

---

### Task 2: Firebase Customer Data Layer & Export Counter
**Files:**
- Modify: `src/lib/firebase.ts`
- Modify: `src/components/EditorWorkspace.tsx`
- Modify: `src/components/MotionVideoStudio.tsx`
- Test: Unit/type check

**Steps:**
- [ ] In `src/lib/firebase.ts`, enhance `syncUserProfile(user)` to initialize new users with `role: 'free_user'`, `status: 'active'`, `totalExports: 0`, and preserve existing fields on update.
- [ ] Add `incrementUserExportCount(userId: string)` using Firestore `increment(1)` and updating `lastActiveAt`.
- [ ] Add `updateUserRoleInFirestore(uid: string, role: string)` and `updateUserStatusInFirestore(uid: string, status: string)`.
- [ ] Wire `incrementUserExportCount` into `EditorWorkspace.tsx` (on ZIP/PDF export completion) and `MotionVideoStudio.tsx` (on MP4 render completion).
- [ ] Verify TypeScript types and commit changes.

---

### Task 3: Studio Auth Gate with Intent Preservation
**Files:**
- Modify: `src/App.tsx`
- Modify: `src/components/LandingPage.tsx`
- Modify: `src/components/AppHeader.tsx`
- Modify: `src/components/AuthModal.tsx`
- Test: Local interactive navigation check

**Steps:**
- [ ] In `src/App.tsx`, introduce intent state: `pendingIntent: { view: 'slicer' | 'video'; file?: File; files?: File[]; sampleUrl?: string; sampleName?: string } | null`.
- [ ] Implement `requireAuth(targetView: 'slicer' | 'video', intentData?: any): boolean`:
  - If user is not logged in, capture `pendingIntent`, set `authPromptMessage`, and open `isAuthOpen = true`. Returns `false`.
  - If user is logged in but `status === 'suspended'`, display blocker toast and return `false`.
  - If user is logged in and active, return `true`.
- [ ] In `App.tsx`'s `useEffect([user])`, when `user` transitions to authenticated, check for `pendingIntent`: execute file loading, set `currentView = pendingIntent.view`, and clear `pendingIntent`.
- [ ] Gate studio triggers on `LandingPage.tsx`: "Launch Slicer", "Motion Video Studio", and file drop zone.
- [ ] Gate navigation in `AppHeader.tsx`: clicking Slicer or Motion Video prompts login if unauthenticated.
- [ ] Update `AuthModal.tsx` to display contextual prompt message when triggered by the studio gate.
- [ ] Verify TypeScript types and commit changes.

---

### Task 4: Admin Console Live Firestore & Backend Sync
**Files:**
- Modify: `src/components/AdminPanelModal.tsx`
- Modify: `mcp-server/remote.ts`
- Test: Admin panel live data check

**Steps:**
- [ ] In `src/components/AdminPanelModal.tsx`, fetch real customer accounts using `getAllUsersFromFirestore()` combined with backend API `/api/v1/admin/users`.
- [ ] Wire role update dropdown to call `updateUserRoleInFirestore(uid, role)` and POST `/api/v1/admin/users/:uid/role`.
- [ ] Wire account suspension toggle to call `updateUserStatusInFirestore(uid, status)` and POST `/api/v1/admin/users/:uid/status`.
- [ ] Calculate live platform metrics (Total Customers, Active Pro Creators, Total Exports) from live Firestore customer records.
- [ ] Verify TypeScript types and commit changes.

---

### Task 5: Full Verification & Automated Browser Testing
**Files:**
- Full repository verification

**Steps:**
- [ ] Run `tsc --noEmit` and confirm 0 errors.
- [ ] Run `npm run build` and confirm production bundle builds cleanly.
- [ ] Run browser subagent on `http://localhost:5173/` to test:
  1. Clicking "Launch Slicer" as an unauthenticated visitor opens AuthModal with gate prompt.
  2. Signing in loads studio view and updates user status.
  3. Exporting records export count.
  4. Admin panel reflects live user record.
- [ ] Push all commits to `origin/main`.
