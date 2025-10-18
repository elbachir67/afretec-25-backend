// src/services/programService.js
import { collection, getDocs, query, where, orderBy } from "firebase/firestore";
import { db } from "./firebase";

/**
 * Récupérer tout le programme de la conférence
 * @returns {Array} Liste de toutes les activités (24)
 */
export const getFullProgram = async () => {
  try {
    const q = query(
      collection(db, "program"),
      orderBy("day", "asc"),
      orderBy("startTime", "asc")
    );

    const snapshot = await getDocs(q);

    return snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
    }));
  } catch (error) {
    console.error("Error getting full program:", error);
    throw error;
  }
};

/**
 * Récupérer le programme d'un jour spécifique
 * @param {number} day - Numéro du jour (1, 2, ou 3)
 * @returns {Array} Liste des activités du jour
 */
export const getProgramByDay = async day => {
  try {
    const q = query(
      collection(db, "program"),
      where("day", "==", day),
      orderBy("startTime", "asc")
    );

    const snapshot = await getDocs(q);

    return snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
    }));
  } catch (error) {
    console.error(`Error getting program for day ${day}:`, error);
    throw error;
  }
};

/**
 * Récupérer les activités par type
 * @param {string} type - Type d'activité ("plenary", "panel", "workshop", "break")
 * @returns {Array} Liste des activités du type spécifié
 */
export const getProgramByType = async type => {
  try {
    const q = query(
      collection(db, "program"),
      where("type", "==", type),
      orderBy("day", "asc"),
      orderBy("startTime", "asc")
    );

    const snapshot = await getDocs(q);

    return snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
    }));
  } catch (error) {
    console.error(`Error getting program by type ${type}:`, error);
    throw error;
  }
};

/**
 * Obtenir un résumé du programme par jour
 * @returns {Object} Résumé avec compteurs par jour et par type
 */
export const getProgramSummary = async () => {
  try {
    const allProgram = await getFullProgram();

    const summary = {
      totalActivities: allProgram.length,
      byDay: {
        1: allProgram.filter(a => a.day === 1).length,
        2: allProgram.filter(a => a.day === 2).length,
        3: allProgram.filter(a => a.day === 3).length,
      },
      byType: {
        plenary: allProgram.filter(a => a.type === "plenary").length,
        panel: allProgram.filter(a => a.type === "panel").length,
        workshop: allProgram.filter(a => a.type === "workshop").length,
        break: allProgram.filter(a => a.type === "break").length,
      },
      dates: {
        day1: "2025-10-20",
        day2: "2025-10-21",
        day3: "2025-10-22",
      },
    };

    return summary;
  } catch (error) {
    console.error("Error getting program summary:", error);
    throw error;
  }
};

/**
 * Obtenir l'activité en cours (basé sur l'heure actuelle)
 * BONUS : Pour affichage dans le dashboard
 * @returns {Object|null} Activité en cours ou null
 */
export const getCurrentActivity = async () => {
  try {
    const now = new Date();
    const currentDate = now.toISOString().split("T")[0]; // YYYY-MM-DD
    const currentTime = now.toISOString().substring(11, 16); // HH:MM

    const allProgram = await getFullProgram();

    // Trouver l'activité dont date = aujourd'hui et startTime <= now <= endTime
    const currentActivity = allProgram.find(activity => {
      return (
        activity.date === currentDate &&
        activity.startTime <= currentTime &&
        activity.endTime >= currentTime
      );
    });

    return currentActivity || null;
  } catch (error) {
    console.error("Error getting current activity:", error);
    return null;
  }
};

/**
 * Obtenir la prochaine activité (basé sur l'heure actuelle)
 * @returns {Object|null} Prochaine activité ou null
 */
export const getNextActivity = async () => {
  try {
    const now = new Date();
    const currentDate = now.toISOString().split("T")[0];
    const currentTime = now.toISOString().substring(11, 16);

    const allProgram = await getFullProgram();

    // Trouver la prochaine activité (date >= aujourd'hui et startTime > now)
    const nextActivity = allProgram.find(activity => {
      if (activity.date > currentDate) {
        return true; // Jour futur
      }
      if (activity.date === currentDate && activity.startTime > currentTime) {
        return true; // Même jour, heure future
      }
      return false;
    });

    return nextActivity || null;
  } catch (error) {
    console.error("Error getting next activity:", error);
    return null;
  }
};

/**
 * Formater une activité pour l'affichage
 * @param {Object} activity - Activité du programme
 * @param {string} language - Langue ("en" ou "fr")
 * @returns {Object} Activité formatée pour affichage
 */
export const formatActivityForDisplay = (activity, language = "fr") => {
  const typeLabels = {
    plenary: { en: "Plenary", fr: "Plénière", icon: "🎤", color: "#1E40AF" },
    panel: { en: "Panel", fr: "Panel", icon: "💬", color: "#F59E0B" },
    workshop: { en: "Workshop", fr: "Atelier", icon: "🛠️", color: "#6366F1" },
    break: { en: "Break", fr: "Pause", icon: "☕", color: "#10B981" },
  };

  const typeInfo = typeLabels[activity.type] || typeLabels.plenary;

  return {
    ...activity,
    displayTitle: activity.title[language] || activity.title.en,
    displayDescription:
      activity.description?.[language] || activity.description?.en || "",
    typeLabel: typeInfo[language],
    typeIcon: typeInfo.icon,
    typeColor: typeInfo.color,
    timeRange: `${activity.startTime} - ${activity.endTime}`,
    dayLabel:
      language === "fr" ? `Jour ${activity.day}` : `Day ${activity.day}`,
  };
};

/**
 * Filtrer les activités principales (sans les breaks)
 * @returns {Array} Activités principales uniquement
 */
export const getMainActivities = async () => {
  try {
    const allProgram = await getFullProgram();

    return allProgram.filter(activity => activity.type !== "break");
  } catch (error) {
    console.error("Error getting main activities:", error);
    throw error;
  }
};
