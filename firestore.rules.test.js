rules_version = '2';

service cloud.firestore {
  match /databases/{database}/documents {

    // دوال مساعدة
    function isSignedIn() {
      return request.auth != null;
    }

    function isOwner(userId) {
      return isSignedIn() && request.auth.uid == userId;
    }

    function hasValidTimestamp(field) {
      return field is timestamp && field <= request.time;
    }

    // --- 1. ARTICLES (المقالات) ---
    match /articles/{articleId} {
      // القراءة فقط للمستخدم المسجّل
      allow get: if isSignedIn();
      allow list: if isSignedIn()
        && (
          resource.data.status == 'published'
          || resource.data.authorId == request.auth.uid
        );

      // الإنشاء: منع انتحال authorId ومنع الحقول الخفية (ghost fields)
      allow create: if isSignedIn()
        && request.resource.data.authorId == request.auth.uid
        && request.resource.data.keys().hasOnly([
          'authorId', 'authorName', 'title', 'excerpt', 'content',
          'category', 'subGenre', 'dossierId', 'tags',
          'readingMinutes', 'status', 'createdAt', 'updatedAt'
        ])
        && request.resource.data.title is string
        && request.resource.data.content is string
        && request.resource.data.content.size() >= 20
        && hasValidTimestamp(request.resource.data.createdAt)
        && hasValidTimestamp(request.resource.data.updatedAt);

      // التعديل والحذف: لصاحب المقال فقط
      allow update: if isOwner(resource.data.authorId)
        && request.resource.data.authorId == resource.data.authorId
        && request.resource.data.keys().hasOnly([
          'authorId', 'authorName', 'title', 'excerpt', 'content',
          'category', 'subGenre', 'dossierId', 'tags',
          'readingMinutes', 'status', 'createdAt', 'updatedAt'
        ])
        && hasValidTimestamp(request.resource.data.updatedAt);

      allow delete: if isOwner(resource.data.authorId);

      // --- 2. COMMENTS (التعليقات على المقال) ---
      match /comments/{commentId} {
        allow get: if isSignedIn();
        allow list: if isSignedIn() && resource.data.articleStatus == 'published';

        allow create: if isSignedIn()
          && request.resource.data.authorId == request.auth.uid
          && request.resource.data.articleId == articleId
          && request.resource.data.articleStatus == 'published'
          && request.resource.data.keys().hasOnly([
            'articleId', 'articleStatus', 'authorId', 'authorName',
            'body', 'createdAt', 'updatedAt'
          ])
          && hasValidTimestamp(request.resource.data.createdAt)
          && hasValidTimestamp(request.resource.data.updatedAt);

        allow update: if isOwner(resource.data.authorId)
          && request.resource.data.authorId == resource.data.authorId
          && hasValidTimestamp(request.resource.data.updatedAt);

        allow delete: if isOwner(resource.data.authorId);
      }

      // --- 6. LIKES (الإعجابات) ---
      match /likes/{userId} {
        allow get, list: if isSignedIn();
        allow create: if isOwner(userId)
          && request.resource.data.userId == request.auth.uid
          && request.resource.data.articleId == articleId
          && request.resource.data.keys().hasOnly(['articleId', 'userId', 'createdAt'])
          && hasValidTimestamp(request.resource.data.createdAt);
        allow delete: if isOwner(userId);
      }
    }

    // --- 3. PRIVATE DRAFTS, BOOKMARKS & FOLLOWING (بيانات المستخدم الخاصة) ---
    match /users/{userId} {
      match /drafts/{draftId} {
        allow read, delete: if isOwner(userId);
        allow create, update: if isOwner(userId)
          && request.resource.data.userId == userId
          && request.resource.data.keys().hasOnly([
            'userId', 'title', 'content', 'category', 'subGenre',
            'createdAt', 'updatedAt'
          ])
          && hasValidTimestamp(request.resource.data.updatedAt);
      }

      match /bookmarks/{articleId} {
        allow read, delete: if isOwner(userId);
        allow create, update: if isOwner(userId)
          && request.resource.data.userId == userId
          && request.resource.data.articleId == articleId
          && request.resource.data.keys().hasOnly([
            'userId', 'articleId', 'title', 'authorName',
            'category', 'subGenre', 'readingMinutes', 'createdAt'
          ])
          && hasValidTimestamp(request.resource.data.createdAt);
      }

      match /following/{targetWriterId} {
        allow read, delete: if isOwner(userId);
        allow create: if isOwner(userId)
          && request.resource.data.followerId == userId
          && request.resource.data.targetWriterId == targetWriterId
          && request.resource.data.keys().hasOnly([
            'followerId', 'targetWriterId', 'displayName', 'createdAt'
          ])
          && hasValidTimestamp(request.resource.data.createdAt);
      }
    }

    // --- 4. WRITER PROFILES (ملفات الكتّاب) ---
    match /writer_profiles/{writerId} {
      allow get: if isSignedIn();
      allow list: if false; // منع استعراض القائمة كاملة

      allow create, update: if isOwner(writerId)
        && request.resource.data.userId == writerId
        && request.resource.data.keys().hasOnly([
          'userId', 'penName', 'handle', 'bio', 'tags',
          'avatarPreset', 'createdAt', 'updatedAt'
        ])
        && hasValidTimestamp(request.resource.data.updatedAt);

      allow delete: if isOwner(writerId);

      // المتابعون للكاتب
      match /followers/{followerId} {
        allow get, list: if isSignedIn();
        allow create: if isOwner(followerId)
          && request.resource.data.followerId == request.auth.uid
          && request.resource.data.targetWriterId == writerId
          && request.resource.data.keys().hasOnly([
            'followerId', 'targetWriterId', 'displayName', 'createdAt'
          ])
          && hasValidTimestamp(request.resource.data.createdAt);
        allow delete: if isOwner(followerId);
      }
    }

    // --- 5. PLATFORM CONFIG (إعدادات المنصة - claim-once owner) ---
    match /app_config/platform {
      allow get: if isSignedIn();
      allow list: if false;

      // أول مستخدم يسجل دخول يثبت ملكيته مرة واحدة فقط
      allow create: if isSignedIn()
        && request.resource.data.ownerUid == request.auth.uid
        && request.resource.data.keys().hasOnly([
          'ownerUid', 'appTagline', 'announcementText',
          'announcementEnabled', 'postsEnabled', 'updatedAt'
        ])
        && hasValidTimestamp(request.resource.data.updatedAt);

      // المالك فقط يعدل، ولا يمكن تغيير ownerUid أو الحذف
      allow update: if isSignedIn()
        && resource.data.ownerUid == request.auth.uid
        && request.resource.data.ownerUid == resource.data.ownerUid
        && request.resource.data.keys().hasOnly([
          'ownerUid', 'appTagline', 'announcementText',
          'announcementEnabled', 'postsEnabled', 'updatedAt'
        ])
        && hasValidTimestamp(request.resource.data.updatedAt);

      allow delete: if false;
    }

    // --- 6. DIRECT MESSAGES (المحادثات والرسائل الخاصة) ---
    match /conversations/{convId} {
      allow get: if isSignedIn()
        && request.auth.uid in resource.data.participantUids;
      allow list: if isSignedIn()
        && request.auth.uid in resource.data.participantUids;

      allow create: if isSignedIn()
        && request.auth.uid in request.resource.data.participantUids
        && request.resource.data.keys().hasOnly([
          'participantUids', 'participantNames', 'lastMessage', 'updatedAt'
        ])
        && hasValidTimestamp(request.resource.data.updatedAt);

      allow update: if isSignedIn()
        && request.auth.uid in resource.data.participantUids
        && request.resource.data.participantUids == resource.data.participantUids
        && hasValidTimestamp(request.resource.data.updatedAt);

      match /messages/{msgId} {
        allow read: if isSignedIn()
          && request.auth.uid in get(/databases/$(database)/documents/conversations/$(convId)).data.participantUids;

        allow create: if isSignedIn()
          && request.auth.uid in request.resource.data.participantUids
          && request.resource.data.senderId == request.auth.uid
          && request.resource.data.conversationId == convId
          && request.resource.data.keys().hasOnly([
            'conversationId', 'senderId', 'senderName',
            'body', 'participantUids', 'createdAt'
          ])
          && hasValidTimestamp(request.resource.data.createdAt);
      }
    }
  }
}
