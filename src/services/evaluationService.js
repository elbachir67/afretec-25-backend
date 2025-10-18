// src/services/evaluationService.js
import {
  collection,
  addDoc,
  query,
  where,
  getDocs,
  doc,
  getDoc,
  updateDoc,
  arrayUnion,
  serverTimestamp,
} from "firebase/firestore";
import { db } from "./firebase";

/**
 * Récupérer le statut global des évaluations
 * @returns {Object} Statut des 3 évaluations
 */
export const getEvaluationStatus = async () => {
  try {
    const configRef = doc(db, "config", "evaluation_status");
    const configSnap = await getDoc(configRef);

    if (!configSnap.exists()) {
      throw new Error("Evaluation config not found");
    }

    return configSnap.data();
  } catch (error) {
    console.error("Error getting evaluation status:", error);
    throw error;
  }
};

/**
 * Récupérer les évaluations déjà complétées par un participant
 * @param {string} participantCode - Code du participant (AF-XXXX)
 * @returns {Array} Liste des types complétés ["day1", "day2"]
 */
export const getCompletedEvaluations = async participantCode => {
  try {
    const q = query(
      collection(db, "evaluations"),
      where("participantCode", "==", participantCode)
    );

    const snapshot = await getDocs(q);

    return snapshot.docs.map(doc => doc.data().evaluationType);
  } catch (error) {
    console.error("Error getting completed evaluations:", error);
    return [];
  }
};

/**
 * Vérifier si un participant peut soumettre une évaluation
 * @param {string} participantCode - Code du participant
 * @param {string} evaluationType - "day1", "day2", ou "final"
 * @returns {Object} { canSubmit: boolean, reason: string }
 */
export const canSubmitEvaluation = async (participantCode, evaluationType) => {
  try {
    // 1. Vérifier si l'évaluation est ouverte
    const status = await getEvaluationStatus();

    if (!status[evaluationType]?.isOpen) {
      return {
        canSubmit: false,
        reason: "evaluation_closed",
      };
    }

    // 2. Vérifier si déjà complétée
    const completed = await getCompletedEvaluations(participantCode);

    if (completed.includes(evaluationType)) {
      return {
        canSubmit: false,
        reason: "already_completed",
      };
    }

    // 3. Vérifier la séquence
    if (evaluationType === "day2" && !completed.includes("day1")) {
      return {
        canSubmit: false,
        reason: "requires_day1",
      };
    }

    if (
      evaluationType === "final" &&
      (!completed.includes("day1") || !completed.includes("day2"))
    ) {
      return {
        canSubmit: false,
        reason: "requires_day1_and_day2",
      };
    }

    return {
      canSubmit: true,
      reason: "ok",
    };
  } catch (error) {
    console.error("Error checking submission eligibility:", error);
    return {
      canSubmit: false,
      reason: "error",
    };
  }
};

/**
 * Soumettre une évaluation (Day 1, Day 2, ou Final)
 * @param {string} participantCode - Code du participant
 * @param {string} evaluationType - "day1", "day2", ou "final"
 * @param {Object} responses - Réponses du formulaire
 * @returns {Object} { success: boolean, evaluationId: string }
 */
export const submitEvaluation = async (
  participantCode,
  evaluationType,
  responses
) => {
  try {
    // 1. Vérifier l'éligibilité
    const eligibility = await canSubmitEvaluation(
      participantCode,
      evaluationType
    );

    if (!eligibility.canSubmit) {
      throw new Error(`Cannot submit: ${eligibility.reason}`);
    }

    // 2. Valider les réponses selon le type
    validateResponses(evaluationType, responses);

    // 3. Créer le document d'évaluation
    const evaluationData = {
      participantCode,
      evaluationType,
      responses,
      completedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    };

    const docRef = await addDoc(collection(db, "evaluations"), evaluationData);

    // 4. Mettre à jour evaluation_status (ajouter le participant)
    const configRef = doc(db, "config", "evaluation_status");
    await updateDoc(configRef, {
      [`${evaluationType}.completedBy`]: arrayUnion(participantCode),
      updatedAt: serverTimestamp(),
    });

    console.log(
      `✅ Evaluation ${evaluationType} submitted by ${participantCode}`
    );

    return {
      success: true,
      evaluationId: docRef.id,
    };
  } catch (error) {
    console.error("Error submitting evaluation:", error);
    throw error;
  }
};

/**
 * Valider les réponses selon le type d'évaluation
 * @param {string} evaluationType - "day1", "day2", ou "final"
 * @param {Object} responses - Réponses à valider
 * @throws {Error} Si validation échoue
 */
const validateResponses = (evaluationType, responses) => {
  if (evaluationType === "day1" || evaluationType === "day2") {
    // PART A - Micro-évaluation journalière
    const requiredFields = [
      "organization",
      "role",
      "reception_quality",
      "info_clarity",
      "facilities",
      "logistical_issues",
      "program_structure",
      "punctuality",
      "enough_time",
      "appreciated",
      "improvements",
    ];

    for (const field of requiredFields) {
      if (!responses[field]) {
        throw new Error(`Missing required field: ${field}`);
      }
    }
  } else if (evaluationType === "final") {
    // PART B - Évaluation finale
    const requiredFields = [
      "fullName",
      "email",
      "university",
      "role",
      "overall_experience",
      "expectations_met",
      "learning_areas",
      "most_impactful", // OBLIGATOIRE
      "network_belonging",
      "collaboration_opportunities",
      "ucad_evaluation",
    ];

    for (const field of requiredFields) {
      if (!responses[field]) {
        throw new Error(`Missing required field: ${field}`);
      }
    }

    // Vérifier que most_impactful n'est pas vide
    if (!responses.most_impactful.trim()) {
      throw new Error("most_impactful cannot be empty");
    }

    // Vérifier que ucad_evaluation a tous les aspects
    const ucadAspects = [
      "welcome",
      "venue_quality",
      "catering",
      "punctuality",
      "communication",
    ];
    for (const aspect of ucadAspects) {
      if (!responses.ucad_evaluation[aspect]) {
        throw new Error(`Missing UCAD evaluation aspect: ${aspect}`);
      }
    }
  }
};

/**
 * Récupérer la prochaine évaluation disponible pour un participant
 * @param {string} participantCode - Code du participant
 * @returns {Object|null} { type, label, isAvailable } ou null si tout est fait
 */
export const getNextEvaluation = async participantCode => {
  try {
    const status = await getEvaluationStatus();
    const completed = await getCompletedEvaluations(participantCode);

    // Day 1
    if (!completed.includes("day1") && status.day1.isOpen) {
      return {
        type: "day1",
        label: { en: "Day 1 Evaluation", fr: "Évaluation Jour 1" },
        isAvailable: true,
        deadline: "October 20, 2025 - 17:00",
      };
    }

    // Day 2
    if (!completed.includes("day2")) {
      if (!status.day2.isOpen) {
        return {
          type: "day2",
          label: { en: "Day 2 Evaluation", fr: "Évaluation Jour 2" },
          isAvailable: false,
          reason: "not_open_yet",
        };
      }

      if (!completed.includes("day1")) {
        return {
          type: "day2",
          label: { en: "Day 2 Evaluation", fr: "Évaluation Jour 2" },
          isAvailable: false,
          reason: "requires_day1",
        };
      }

      return {
        type: "day2",
        label: { en: "Day 2 Evaluation", fr: "Évaluation Jour 2" },
        isAvailable: true,
        deadline: "October 21, 2025 - 17:30",
      };
    }

    // Final
    if (!completed.includes("final")) {
      if (!status.final.isOpen) {
        return {
          type: "final",
          label: { en: "Final Evaluation", fr: "Évaluation Finale" },
          isAvailable: false,
          reason: "not_open_yet",
        };
      }

      if (!completed.includes("day1") || !completed.includes("day2")) {
        return {
          type: "final",
          label: { en: "Final Evaluation", fr: "Évaluation Finale" },
          isAvailable: false,
          reason: "requires_day1_and_day2",
        };
      }

      return {
        type: "final",
        label: { en: "Final Evaluation", fr: "Évaluation Finale" },
        isAvailable: true,
        deadline: "October 22, 2025 - 12:30",
      };
    }

    // Tout est complété
    return null;
  } catch (error) {
    console.error("Error getting next evaluation:", error);
    return null;
  }
};

/**
 * Récupérer le résumé des évaluations d'un participant
 * @param {string} participantCode - Code du participant
 * @returns {Object} Résumé complet
 */
export const getParticipantEvaluationSummary = async participantCode => {
  try {
    const completed = await getCompletedEvaluations(participantCode);
    const status = await getEvaluationStatus();

    return {
      day1: {
        isCompleted: completed.includes("day1"),
        isOpen: status.day1.isOpen,
        icon: completed.includes("day1")
          ? "✅"
          : status.day1.isOpen
          ? "🔴"
          : "🔒",
      },
      day2: {
        isCompleted: completed.includes("day2"),
        isOpen: status.day2.isOpen,
        canStart: completed.includes("day1"),
        icon: completed.includes("day2")
          ? "✅"
          : status.day2.isOpen && completed.includes("day1")
          ? "🔴"
          : "🔒",
      },
      final: {
        isCompleted: completed.includes("final"),
        isOpen: status.final.isOpen,
        canStart: completed.includes("day1") && completed.includes("day2"),
        icon: completed.includes("final")
          ? "✅"
          : status.final.isOpen &&
            completed.includes("day1") &&
            completed.includes("day2")
          ? "🔴"
          : "🔒",
      },
      totalCompleted: completed.length,
      totalRequired: 3,
      progress: Math.round((completed.length / 3) * 100),
    };
  } catch (error) {
    console.error("Error getting evaluation summary:", error);
    return null;
  }
};

/**
 * ADMIN UNIQUEMENT : Ouvrir une évaluation
 * @param {string} evaluationType - "day1", "day2", ou "final"
 */
export const openEvaluation = async evaluationType => {
  try {
    const configRef = doc(db, "config", "evaluation_status");

    await updateDoc(configRef, {
      [`${evaluationType}.isOpen`]: true,
      [`${evaluationType}.openedAt`]: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    console.log(`✅ ${evaluationType} evaluation opened`);
  } catch (error) {
    console.error("Error opening evaluation:", error);
    throw error;
  }
};

/**
 * ADMIN UNIQUEMENT : Fermer une évaluation
 * @param {string} evaluationType - "day1", "day2", ou "final"
 */
export const closeEvaluation = async evaluationType => {
  try {
    const configRef = doc(db, "config", "evaluation_status");

    await updateDoc(configRef, {
      [`${evaluationType}.isOpen`]: false,
      [`${evaluationType}.closedAt`]: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    console.log(`✅ ${evaluationType} evaluation closed`);
  } catch (error) {
    console.error("Error closing evaluation:", error);
    throw error;
  }
};
