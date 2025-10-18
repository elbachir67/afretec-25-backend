// src/seedProgram.js
const admin = require("firebase-admin");
const serviceAccount = require("./serviceAccountKey.json");
const PROGRAM_DATA = require("./data/program_data.json");

// Initialiser Firebase Admin
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  databaseURL: "https://afretec-pulse.firebaseio.com",
});

const db = admin.firestore();

async function seedProgram() {
  console.log("🌱 Starting program import...");

  try {
    // 1. Nettoyer la collection program existante
    const existingProgram = await db.collection("program").get();

    if (!existingProgram.empty) {
      console.log(
        `  🗑️  Deleting ${existingProgram.size} existing program entries...`
      );
      const batch = db.batch();
      existingProgram.docs.forEach(doc => batch.delete(doc.ref));
      await batch.commit();
    }

    // 2. Importer les nouvelles données
    console.log(`  📥 Importing ${PROGRAM_DATA.length} activities...`);

    let imported = 0;
    for (const activity of PROGRAM_DATA) {
      await db
        .collection("program")
        .doc(activity.id)
        .set({
          ...activity,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      imported++;

      // Log progress every 5 activities
      if (imported % 5 === 0) {
        console.log(
          `  ✓ Imported ${imported}/${PROGRAM_DATA.length} activities`
        );
      }
    }

    console.log("✅ Program import complete!");
    console.log(`📊 Summary:`);
    console.log(
      `   - Day 1: ${PROGRAM_DATA.filter(a => a.day === 1).length} activities`
    );
    console.log(
      `   - Day 2: ${PROGRAM_DATA.filter(a => a.day === 2).length} activities`
    );
    console.log(
      `   - Day 3: ${PROGRAM_DATA.filter(a => a.day === 3).length} activities`
    );
    console.log(`   - Total: ${PROGRAM_DATA.length} activities`);
  } catch (error) {
    console.error("❌ Error importing program:", error);
    process.exit(1);
  }

  process.exit(0);
}

// Exécuter le script
seedProgram();
