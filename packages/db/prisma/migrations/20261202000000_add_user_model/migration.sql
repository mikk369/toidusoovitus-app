-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- Migrate existing data: create admin user for existing "toidu" userId
-- The admin user gets a placeholder hash; the CLI create-user script will set the real password.
INSERT OR IGNORE INTO "User" ("id", "username", "passwordHash")
  SELECT 'admin-toidu', 'admin', 'placeholder:must-reset'
  WHERE EXISTS (SELECT 1 FROM "Rating" WHERE "userId" = 'toidu')
     OR EXISTS (SELECT 1 FROM "UserProfile" WHERE "userId" = 'toidu')
     OR EXISTS (SELECT 1 FROM "Suggestion" WHERE "userId" = 'toidu');

-- Point existing data from string "toidu" to the new User record id
UPDATE "Rating" SET "userId" = 'admin-toidu' WHERE "userId" = 'toidu';
UPDATE "UserProfile" SET "userId" = 'admin-toidu' WHERE "userId" = 'toidu';
UPDATE "Suggestion" SET "userId" = 'admin-toidu' WHERE "userId" = 'toidu';

-- RedefineTables (SQLite doesn't support ADD CONSTRAINT, so we recreate tables with FK)
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

-- Rating: add FK to User
CREATE TABLE "new_Rating" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "recipeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "liked" BOOLEAN NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Rating_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Rating_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Rating" ("id", "recipeId", "userId", "liked", "createdAt")
  SELECT "id", "recipeId", "userId", "liked", "createdAt" FROM "Rating";
DROP TABLE "Rating";
ALTER TABLE "new_Rating" RENAME TO "Rating";
CREATE INDEX "Rating_userId_idx" ON "Rating"("userId");
CREATE INDEX "Rating_recipeId_idx" ON "Rating"("recipeId");

-- UserProfile: add FK to User
CREATE TABLE "new_UserProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "preferenceWeights" TEXT NOT NULL DEFAULT '{}',
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "UserProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_UserProfile" ("id", "userId", "preferenceWeights", "updatedAt")
  SELECT "id", "userId", "preferenceWeights", "updatedAt" FROM "UserProfile";
DROP TABLE "UserProfile";
ALTER TABLE "new_UserProfile" RENAME TO "UserProfile";
CREATE UNIQUE INDEX "UserProfile_userId_key" ON "UserProfile"("userId");

-- Suggestion: add FK to User
CREATE TABLE "new_Suggestion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "recipeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "explore" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Suggestion_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Suggestion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Suggestion" ("id", "recipeId", "userId", "day", "explore", "createdAt")
  SELECT "id", "recipeId", "userId", "day", "explore", "createdAt" FROM "Suggestion";
DROP TABLE "Suggestion";
ALTER TABLE "new_Suggestion" RENAME TO "Suggestion";
CREATE INDEX "Suggestion_userId_createdAt_idx" ON "Suggestion"("userId", "createdAt");
CREATE UNIQUE INDEX "Suggestion_userId_day_key" ON "Suggestion"("userId", "day");

PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
