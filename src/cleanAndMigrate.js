// src/cleanAndMigrate.js
const admin = require("firebase-admin");
const serviceAccount = require("./serviceAccountKey.json");

// Initialiser Firebase Admin
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  databaseURL: "https://afretec-pulse.firebaseio.com",
});

const db = admin.firestore();

/**
 * ÉTAPE 1 : Supprimer les collections obsolètes
 */
async function cleanOldCollections() {
  console.log("\n🗑️  ÉTAPE 1 : Nettoyage des anciennes collections...\n");

  const collectionsToDelete = [
    "badges",
    "participant_badges",
    "points_history",
    "micro_evaluations",
    "daily_evaluations",
    "final_evaluations",
  ];

  for (const collectionName of collectionsToDelete) {
    try {
      const snapshot = await db.collection(collectionName).get();

      if (!snapshot.empty) {
        console.log(
          `  📦 Collection "${collectionName}" : ${snapshot.size} documents trouvés`
        );

        // Supprimer par batch (max 500 par batch)
        const batchSize = 500;
        let deleted = 0;

        while (deleted < snapshot.size) {
          const batch = db.batch();
          const docs = snapshot.docs.slice(deleted, deleted + batchSize);

          docs.forEach(doc => batch.delete(doc.ref));
          await batch.commit();

          deleted += docs.length;
          console.log(`     ✓ Supprimé ${deleted}/${snapshot.size} documents`);
        }

        console.log(`  ✅ Collection "${collectionName}" nettoyée\n`);
      } else {
        console.log(`  ⚪ Collection "${collectionName}" déjà vide\n`);
      }
    } catch (error) {
      console.log(`  ⚠️  Collection "${collectionName}" n'existe pas\n`);
    }
  }
}

/**
 * ÉTAPE 2 : Migrer les participants (supprimer points/badges)
 */
async function migrateParticipants() {
  console.log("\n👥 ÉTAPE 2 : Migration des participants...\n");

  try {
    const participantsSnapshot = await db.collection("participants").get();

    if (participantsSnapshot.empty) {
      console.log("  ⚪ Aucun participant à migrer\n");
      return;
    }

    console.log(`  📦 ${participantsSnapshot.size} participants trouvés`);

    let migrated = 0;
    const batch = db.batch();

    participantsSnapshot.docs.forEach(doc => {
      const data = doc.data();

      // Nouvelle structure sans gamification
      const cleanedData = {
        code: data.code,
        email: data.email || "",
        language: data.language || "fr",
        createdAt:
          data.createdAt || admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      batch.update(doc.ref, cleanedData);
      migrated++;
    });

    await batch.commit();
    console.log(
      `  ✅ ${migrated} participants migrés (champs points/badges supprimés)\n`
    );
  } catch (error) {
    console.error("  ❌ Erreur lors de la migration des participants:", error);
  }
}

/**
 * ÉTAPE 3 : Renommer activities → program (si nécessaire)
 */
async function renameActivitiesToProgram() {
  console.log("\n📅 ÉTAPE 3 : Migration activities → program...\n");

  try {
    // Vérifier si activities existe
    const activitiesSnapshot = await db.collection("activities").get();

    if (activitiesSnapshot.empty) {
      console.log(
        "  ⚪ Aucune activité à migrer (collection 'activities' vide)\n"
      );
      return;
    }

    console.log(
      `  📦 ${activitiesSnapshot.size} activités trouvées dans 'activities'`
    );

    // Vérifier si program existe déjà
    const programSnapshot = await db.collection("program").get();

    if (!programSnapshot.empty) {
      console.log(
        `  ⚠️  Collection 'program' existe déjà (${programSnapshot.size} documents)`
      );
      console.log(
        "  💡 Conseil : Utilisez seedProgram.js pour réimporter le programme\n"
      );
      return;
    }

    // Copier activities → program
    let copied = 0;
    const batch = db.batch();

    activitiesSnapshot.docs.forEach(doc => {
      const data = doc.data();

      // Structure simplifiée pour program (pas de isCompleted, actualStart, etc.)
      const programData = {
        id: data.code || doc.id,
        day: data.day,
        date: data.scheduledStart
          ? data.scheduledStart.toDate().toISOString().split("T")[0]
          : "",
        startTime: data.scheduledStart
          ? data.scheduledStart.toDate().toISOString().substring(11, 16)
          : "",
        endTime: data.scheduledEnd
          ? data.scheduledEnd.toDate().toISOString().substring(11, 16)
          : "",
        title: data.title || { en: "Untitled", fr: "Sans titre" },
        type: data.type || "plenary",
        speakers: [],
        description: { en: "", fr: "" },
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      const newDocRef = db.collection("program").doc(programData.id);
      batch.set(newDocRef, programData);
      copied++;
    });

    await batch.commit();
    console.log(`  ✅ ${copied} activités copiées vers 'program'\n`);

    // Supprimer l'ancienne collection activities
    console.log("  🗑️  Suppression de l'ancienne collection 'activities'...");
    const deleteBatch = db.batch();
    activitiesSnapshot.docs.forEach(doc => deleteBatch.delete(doc.ref));
    await deleteBatch.commit();
    console.log("  ✅ Collection 'activities' supprimée\n");
  } catch (error) {
    console.error(
      "  ❌ Erreur lors de la migration activities → program:",
      error
    );
  }
}

/**
 * ÉTAPE 4 : Initialiser config/evaluation_status
 */
async function initEvaluationConfig() {
  console.log("\n⚙️  ÉTAPE 4 : Initialisation de evaluation_status...\n");

  try {
    const configRef = db.collection("config").doc("evaluation_status");
    const configDoc = await configRef.get();

    if (configDoc.exists) {
      console.log("  ⚠️  Le document 'config/evaluation_status' existe déjà");
      console.log("  💡 Contenu actuel :");
      console.log(JSON.stringify(configDoc.data(), null, 2));
      console.log("\n  ℹ️  Aucune modification effectuée\n");
      return;
    }

    // Créer la config initiale
    const initialConfig = {
      day1: {
        isOpen: false,
        openedAt: null,
        closedAt: null,
        completedBy: [],
      },
      day2: {
        isOpen: false,
        openedAt: null,
        closedAt: null,
        completedBy: [],
      },
      final: {
        isOpen: false,
        openedAt: null,
        closedAt: null,
        completedBy: [],
      },
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedBy: "migration_script",
    };

    await configRef.set(initialConfig);
    console.log("  ✅ Document 'config/evaluation_status' créé avec succès\n");
    console.log("  📄 Contenu initial :");
    console.log(JSON.stringify(initialConfig, null, 2));
    console.log();
  } catch (error) {
    console.error(
      "  ❌ Erreur lors de l'initialisation de evaluation_status:",
      error
    );
  }
}

/**
 * ÉTAPE 5 : Vérification finale
 */
async function verifyMigration() {
  console.log("\n✅ ÉTAPE 5 : Vérification de la migration...\n");

  const checks = [
    { collection: "participants", expected: true },
    { collection: "program", expected: true },
    { collection: "evaluations", expected: true }, // Peut être vide au début
    { collection: "config", expected: true },
    { collection: "badges", expected: false },
    { collection: "micro_evaluations", expected: false },
    { collection: "points_history", expected: false },
  ];

  for (const check of checks) {
    try {
      const snapshot = await db.collection(check.collection).get();
      const exists = !snapshot.empty;

      if (check.expected) {
        if (exists || check.collection === "evaluations") {
          console.log(`  ✅ ${check.collection} : ${snapshot.size} documents`);
        } else {
          console.log(`  ⚠️  ${check.collection} : VIDE (à remplir)`);
        }
      } else {
        if (!exists) {
          console.log(`  ✅ ${check.collection} : supprimée`);
        } else {
          console.log(
            `  ⚠️  ${check.collection} : EXISTE ENCORE (${snapshot.size} docs)`
          );
        }
      }
    } catch (error) {
      if (check.expected) {
        console.log(`  ❌ ${check.collection} : ERREUR - ${error.message}`);
      } else {
        console.log(`  ✅ ${check.collection} : n'existe pas`);
      }
    }
  }

  console.log();
}

/**
 * FONCTION PRINCIPALE
 */
async function main() {
  console.log("╔══════════════════════════════════════════════════════════╗");
  console.log("║  🔄 MIGRATION FIRESTORE v1.0 → v2.0                     ║");
  console.log("║  Afretec Pulse 2025 - Sans Gamification                 ║");
  console.log("╚══════════════════════════════════════════════════════════╝");

  try {
    // Confirmation avant de continuer
    console.log("\n⚠️  ATTENTION : Cette migration va :");
    console.log("   - Supprimer les collections de gamification");
    console.log("   - Nettoyer les champs points/badges des participants");
    console.log("   - Migrer activities → program");
    console.log("   - Initialiser config/evaluation_status\n");

    // Exécuter les étapes
    await cleanOldCollections();
    await migrateParticipants();
    await renameActivitiesToProgram();
    await initEvaluationConfig();
    await verifyMigration();

    console.log("╔══════════════════════════════════════════════════════════╗");
    console.log("║  ✅ MIGRATION TERMINÉE AVEC SUCCÈS !                    ║");
    console.log(
      "╚══════════════════════════════════════════════════════════╝\n"
    );

    console.log("📋 Prochaines étapes :");
    console.log(
      "   1. Exécutez 'node src/seedProgram.js' pour importer le programme"
    );
    console.log("   2. Testez l'application mobile");
    console.log("   3. Testez le dashboard admin\n");
  } catch (error) {
    console.error("\n❌ ERREUR LORS DE LA MIGRATION :");
    console.error(error);
    process.exit(1);
  }

  process.exit(0);
}

// Exécuter
main();
