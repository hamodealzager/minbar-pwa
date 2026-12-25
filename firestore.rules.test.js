const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const ALICE_UID = "alice_123";
const BOB_UID = "bob_456";

const [emulatorHost, emulatorPortStr] = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085").split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

function pastTimestamp() {
  return new Date(Date.now() - 5000);
}

before(async () => {
  const rules = fs.readFileSync("./firestore.rules", "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: emulatorHost,
      port: emulatorPort,
    },
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  if (testEnv) {
    await testEnv.clearFirestore();
  }
});

// --- 1. ARTICLES SECURITY TESTS ---

test("Unauthenticated user: cannot list or read articles", async () => {
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  await assertFails(unauthDb.collection("articles").where("status", "==", "published").get());
  await assertFails(unauthDb.collection("articles").doc("art_1").get());
});

test("Authenticated user: cannot list articles without matching rule filter", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  await assertFails(aliceDb.collection("articles").get());
});

test("Authenticated user: can create and query published articles", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const ts = pastTimestamp();
  await assertSucceeds(
    aliceDb.collection("articles").doc("art_1").set({
      authorId: ALICE_UID,
      authorName: "أحمد الكاتب",
      title: "في معنى الكلمة الحرة",
      excerpt: "مقدمة تأملية حول الأدب والإنسان.",
      content: "هذه مساحة للكتابة والتأمل الحر في قضايا الإنسان والأدب المعاصر.",
      category: "thought",
      subGenre: "فكر وفلسفة",
      dossierId: "contemporary_human",
      tags: ["فكر", "إنسان"],
      readingMinutes: 3,
      status: "published",
      createdAt: ts,
      updatedAt: ts,
    })
  );

  await assertSucceeds(
    aliceDb.collection("articles").where("status", "==", "published").get()
  );
  await assertSucceeds(
    aliceDb.collection("articles").where("authorId", "==", ALICE_UID).get()
  );
});

test("Authenticated user: cannot spoof authorId or inject ghost field on article create", async () => {
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const ts = pastTimestamp();
  await assertFails(
    bobDb.collection("articles").doc("art_spoof").set({
      authorId: ALICE_UID,
      authorName: "منتحل",
      title: "نص منتحل",
      content: "محتوى طويل بما يكفي للاختبار الأمني في القواعد.",
      category: "literature",
      subGenre: "شعر",
      readingMinutes: 2,
      status: "published",
      createdAt: ts,
      updatedAt: ts,
    })
  );

  await assertFails(
    bobDb.collection("articles").doc("art_ghost").set({
      authorId: BOB_UID,
      authorName: "بوب",
      title: "نص مع حقل خفي",
      content: "محتوى طويل بما يكفي للاختبار الأمني في القواعد.",
      category: "literature",
      subGenre: "شعر",
      readingMinutes: 2,
      status: "published",
      isFeaturedAdmin: true,
      createdAt: ts,
      updatedAt: ts,
    })
  );
});

test("Authenticated user: cannot update or delete another user's article", async () => {
  const ts = pastTimestamp();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await context.firestore().collection("articles").doc("art_alice").set({
      authorId: ALICE_UID,
      authorName: "أليس",
      title: "قصيدة الفجر",
      content: "محتوى قصيدة طويلة بما يكفي ليتجاوز عشرين حرفاً.",
      category: "literature",
      subGenre: "شعر",
      readingMinutes: 2,
      status: "published",
      createdAt: ts,
      updatedAt: ts,
    });
  });

  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  await assertFails(
    bobDb.collection("articles").doc("art_alice").update({
      title: "عنوان معدل",
      updatedAt: pastTimestamp(),
    })
  );
  await assertFails(bobDb.collection("articles").doc("art_alice").delete());
});

// --- 2. COMMENTS SECURITY TESTS ---

test("Authenticated user: can comment on published article and query comments", async () => {
  const ts = pastTimestamp();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await context.firestore().collection("articles").doc("art_pub").set({
      authorId: ALICE_UID,
      authorName: "أليس",
      title: "مقال منشور",
      content: "محتوى المقال المنشور للنقاش العام والتأمل الفكري.",
      category: "humanity",
      subGenre: "شهادة إنسانية",
      readingMinutes: 4,
      status: "published",
      createdAt: ts,
      updatedAt: ts,
    });
  });

  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  await assertSucceeds(
    bobDb.collection("articles").doc("art_pub").collection("comments").doc("c_1").set({
      articleId: "art_pub",
      articleStatus: "published",
      authorId: BOB_UID,
      authorName: "قارئ متأمل",
      body: "نص مؤثر يلامس الواقع الإنساني بصدق.",
      createdAt: ts,
      updatedAt: ts,
    })
  );

  await assertSucceeds(
    bobDb.collection("articles").doc("art_pub").collection("comments")
      .where("articleStatus", "==", "published").get()
  );

  // Alice cannot delete Bob's comment
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  await assertFails(
    aliceDb.collection("articles").doc("art_pub").collection("comments").doc("c_1").delete()
  );
});

// --- 3. PRIVATE DRAFTS & BOOKMARKS ISOLATION TESTS ---

test("Private drafts and bookmarks: strictly isolated to owner", async () => {
  const ts = pastTimestamp();
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("drafts").doc("d_1").set({
      userId: ALICE_UID,
      title: "مسودة رواية",
      content: "بداية فصل روائي قيد الكتابة.",
      category: "literature",
      subGenre: "فصل روائي",
      createdAt: ts,
      updatedAt: ts,
    })
  );

  await assertFails(
    bobDb.collection("users").doc(ALICE_UID).collection("drafts").get()
  );
  await assertFails(
    bobDb.collection("users").doc(ALICE_UID).collection("drafts").doc("d_1").get()
  );

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("bookmarks").doc("art_1").set({
      userId: ALICE_UID,
      articleId: "art_1",
      title: "في معنى الكلمة",
      authorName: "أحمد",
      category: "thought",
      subGenre: "فكر وفلسفة",
      readingMinutes: 3,
      createdAt: ts,
    })
  );

  await assertFails(
    bobDb.collection("users").doc(ALICE_UID).collection("bookmarks").get()
  );
});

// --- 4. WRITER PROFILES TESTS ---

test("Writer profiles: owner can write, signed-in can get, list is blocked", async () => {
  const ts = pastTimestamp();
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();

  await assertSucceeds(
    aliceDb.collection("writer_profiles").doc(ALICE_UID).set({
      userId: ALICE_UID,
      penName: "ليلى الشاعرة",
      handle: "layla.poet",
      bio: "كاتبة في الأدب والشعر وقضايا الإنسان.",
      tags: ["شعر", "تأملات"],
      avatarPreset: "quill_burgundy",
      createdAt: ts,
      updatedAt: ts,
    })
  );

  await assertSucceeds(bobDb.collection("writer_profiles").doc(ALICE_UID).get());
  await assertFails(bobDb.collection("writer_profiles").get());
  await assertFails(
    bobDb.collection("writer_profiles").doc(ALICE_UID).update({
      penName: "منتحل",
      updatedAt: pastTimestamp(),
    })
  );
  // Rejects email/PII ghost field
  await assertFails(
    bobDb.collection("writer_profiles").doc(BOB_UID).set({
      userId: BOB_UID,
      penName: "بوب",
      bio: "نبذة",
      email: "hidden@example.com",
      createdAt: ts,
      updatedAt: ts,
    })
  );
});

// --- 5. PLATFORM CONFIG (CLAIM-ONCE OWNER) TESTS ---

test("Platform config: claim-once owner lock and immutable ownerUid", async () => {
  const ts = pastTimestamp();
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();

  // First signed-in user can claim ownership once
  await assertSucceeds(
    aliceDb.collection("app_config").doc("platform").set({
      ownerUid: ALICE_UID,
      appTagline: "شعار المنبر",
      announcementText: "",
      announcementEnabled: false,
      postsEnabled: true,
      updatedAt: ts,
    })
  );

  // Another user cannot overwrite or update config
  await assertFails(
    bobDb.collection("app_config").doc("platform").set({
      ownerUid: BOB_UID,
      appTagline: "استيلاء",
      announcementText: "",
      announcementEnabled: false,
      postsEnabled: true,
      updatedAt: pastTimestamp(),
    })
  );
  await assertFails(
    bobDb.collection("app_config").doc("platform").update({
      postsEnabled: false,
      updatedAt: pastTimestamp(),
    })
  );

  // Owner can update settings, cannot change ownerUid or delete
  await assertSucceeds(
    aliceDb.collection("app_config").doc("platform").update({
      announcementText: "أهلاً بكم",
      announcementEnabled: true,
      updatedAt: pastTimestamp(),
    })
  );
  await assertFails(
    aliceDb.collection("app_config").doc("platform").update({
      ownerUid: BOB_UID,
      updatedAt: pastTimestamp(),
    })
  );
  await assertFails(aliceDb.collection("app_config").doc("platform").delete());
  await assertFails(aliceDb.collection("app_config").get());
});

// --- 6. FOLLOWS, LIKES & PRIVATE MESSAGING TESTS ---

test("Follows and Likes: strictly scoped to actor UID", async () => {
  const ts = pastTimestamp();
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();

  await assertSucceeds(
    bobDb.collection("writer_profiles").doc(ALICE_UID).collection("followers").doc(BOB_UID).set({
      followerId: BOB_UID,
      targetWriterId: ALICE_UID,
      displayName: "بوب",
      createdAt: ts,
    })
  );
  await assertFails(
    bobDb.collection("writer_profiles").doc(ALICE_UID).collection("followers").doc(ALICE_UID).set({
      followerId: ALICE_UID,
      targetWriterId: ALICE_UID,
      displayName: "منتحل",
      createdAt: ts,
    })
  );

  await assertSucceeds(
    bobDb.collection("users").doc(BOB_UID).collection("following").doc(ALICE_UID).set({
      followerId: BOB_UID,
      targetWriterId: ALICE_UID,
      displayName: "أليس",
      createdAt: ts,
    })
  );
  await assertFails(
    aliceDb.collection("users").doc(BOB_UID).collection("following").get()
  );

  await assertSucceeds(
    bobDb.collection("articles").doc("art_1").collection("likes").doc(BOB_UID).set({
      articleId: "art_1",
      userId: BOB_UID,
      createdAt: ts,
    })
  );
  await assertFails(
    aliceDb.collection("articles").doc("art_1").collection("likes").doc(BOB_UID).delete()
  );
});

test("Direct messages: strictly restricted to participants", async () => {
  const ts = pastTimestamp();
  const charlieUid = "charlie_789";
  const convId = `${ALICE_UID}_${BOB_UID}`;
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const charlieDb = testEnv.authenticatedContext(charlieUid).firestore();

  await assertSucceeds(
    aliceDb.collection("conversations").doc(convId).set({
      participantUids: [ALICE_UID, BOB_UID],
      participantNames: { [ALICE_UID]: "أليس", [BOB_UID]: "بوب" },
      lastMessage: "مرحباً",
      updatedAt: ts,
    })
  );

  await assertSucceeds(
    aliceDb.collection("conversations").doc(convId).collection("messages").doc("m_1").set({
      conversationId: convId,
      senderId: ALICE_UID,
      senderName: "أليس",
      body: "مرحباً يا بوب!",
      participantUids: [ALICE_UID, BOB_UID],
      createdAt: ts,
    })
  );

  // Participant Bob can read the conversation and reply
  await assertSucceeds(bobDb.collection("conversations").doc(convId).get());
  await assertSucceeds(
    bobDb.collection("conversations").doc(convId).collection("messages").doc("m_2").set({
      conversationId: convId,
      senderId: BOB_UID,
      senderName: "بوب",
      body: "أهلاً يا أليس!",
      participantUids: [ALICE_UID, BOB_UID],
      createdAt: pastTimestamp(),
    })
  );

  // Alice cannot spoof Bob as senderId
  await assertFails(
    aliceDb.collection("conversations").doc(convId).collection("messages").doc("m_spoof").set({
      conversationId: convId,
      senderId: BOB_UID,
      senderName: "بوب",
      body: "رسالة منتحلة",
      participantUids: [ALICE_UID, BOB_UID],
      createdAt: pastTimestamp(),
    })
  );

  // Outsider Charlie cannot read or write conversation or messages
  await assertFails(charlieDb.collection("conversations").doc(convId).get());
  await assertFails(
    charlieDb.collection("conversations").doc(convId).collection("messages").get()
  );
});
