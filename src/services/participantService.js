// src/services/participantService.js
import {
  collection,
  addDoc,
  query,
  where,
  getDocs,
  serverTimestamp,
} from "firebase/firestore";
import { db } from "./firebase";
import { generateCode } from "../constants/utils";

/**
 * Créer un nouveau participant
 * @param {string} email - Email du participant
 * @param {string} language - Langue préférée ("en" ou "fr")
 * @returns {Object} { success: boolean, code: string, id: string }
 */
export const createParticipant = async (email, language = "fr") => {
  try {
    // 1. Générer un code unique
    let code = generateCode();
    let codeExists = true;
    let attempts = 0;

    // Vérifier l'unicité du code (max 10 tentatives)
    while (codeExists && attempts < 10) {
      const existingParticipant = await getParticipantByCode(code);

      if (!existingParticipant) {
        codeExists = false;
      } else {
        code = generateCode();
        attempts++;
      }
    }

    if (codeExists) {
      throw new Error("Failed to generate unique code after 10 attempts");
    }

    // 2. Créer le participant dans Firestore
    const participantData = {
      code,
      email,
      language,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const docRef = await addDoc(
      collection(db, "participants"),
      participantData
    );

    console.log(`✅ Participant created: ${code} (${email})`);

    return {
      success: true,
      code,
      id: docRef.id,
    };
  } catch (error) {
    console.error("Error creating participant:", error);
    throw error;
  }
};

/**
 * Récupérer un participant par son code
 * @param {string} code - Code du participant (AF-XXXX)
 * @returns {Object|null} Participant ou null si non trouvé
 */
export const getParticipantByCode = async code => {
  try {
    const q = query(
      collection(db, "participants"),
      where("code", "==", code.toUpperCase())
    );

    const snapshot = await getDocs(q);

    if (snapshot.empty) {
      return null;
    }

    const doc = snapshot.docs[0];
    return {
      id: doc.id,
      ...doc.data(),
    };
  } catch (error) {
    console.error("Error getting participant by code:", error);
    throw error;
  }
};

/**
 * Récupérer un participant par son email
 * @param {string} email - Email du participant
 * @returns {Object|null} Participant ou null si non trouvé
 */
export const getParticipantByEmail = async email => {
  try {
    const q = query(
      collection(db, "participants"),
      where("email", "==", email.toLowerCase())
    );

    const snapshot = await getDocs(q);

    if (snapshot.empty) {
      return null;
    }

    const doc = snapshot.docs[0];
    return {
      id: doc.id,
      ...doc.data(),
    };
  } catch (error) {
    console.error("Error getting participant by email:", error);
    throw error;
  }
};

/**
 * Récupérer tous les participants
 * @returns {Array} Liste de tous les participants
 */
export const getAllParticipants = async () => {
  try {
    const snapshot = await getDocs(collection(db, "participants"));

    return snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
    }));
  } catch (error) {
    console.error("Error getting all participants:", error);
    throw error;
  }
};

/**
 * Obtenir les statistiques des participants
 * @returns {Object} Statistiques globales
 */
export const getParticipantsStats = async () => {
  try {
    const participants = await getAllParticipants();

    const stats = {
      total: participants.length,
      byLanguage: {
        fr: participants.filter(p => p.language === "fr").length,
        en: participants.filter(p => p.language === "en").length,
      },
      registrationDates: {
        today: 0,
        thisWeek: 0,
        thisMonth: 0,
      },
    };

    // Calculer les inscriptions récentes
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekAgo = new Date(today);
    weekAgo.setDate(weekAgo.getDate() - 7);
    const monthAgo = new Date(today);
    monthAgo.setMonth(monthAgo.getMonth() - 1);

    participants.forEach(p => {
      if (p.createdAt) {
        const createdDate = p.createdAt.toDate();

        if (createdDate >= today) {
          stats.registrationDates.today++;
        }
        if (createdDate >= weekAgo) {
          stats.registrationDates.thisWeek++;
        }
        if (createdDate >= monthAgo) {
          stats.registrationDates.thisMonth++;
        }
      }
    });

    return stats;
  } catch (error) {
    console.error("Error getting participants stats:", error);
    throw error;
  }
};

/**
 * Vérifier si un code est valide et existe
 * @param {string} code - Code à vérifier
 * @returns {boolean} True si le code existe
 */
export const isValidParticipantCode = async code => {
  try {
    // Vérifier le format
    if (!/^AF-\d{4}$/.test(code.toUpperCase())) {
      return false;
    }

    // Vérifier l'existence
    const participant = await getParticipantByCode(code);
    return participant !== null;
  } catch (error) {
    console.error("Error validating participant code:", error);
    return false;
  }
};

/**
 * Obtenir le profil complet d'un participant avec ses évaluations
 * @param {string} participantCode - Code du participant
 * @returns {Object} Profil complet
 */
export const getParticipantProfile = async participantCode => {
  try {
    const participant = await getParticipantByCode(participantCode);

    if (!participant) {
      throw new Error("Participant not found");
    }

    // Récupérer les évaluations du participant
    const {
      getCompletedEvaluations,
      getParticipantEvaluationSummary,
    } = require("./evaluationService");

    const completedEvaluations = await getCompletedEvaluations(participantCode);
    const evaluationSummary = await getParticipantEvaluationSummary(
      participantCode
    );

    return {
      ...participant,
      evaluations: {
        completed: completedEvaluations,
        summary: evaluationSummary,
      },
    };
  } catch (error) {
    console.error("Error getting participant profile:", error);
    throw error;
  }
};
