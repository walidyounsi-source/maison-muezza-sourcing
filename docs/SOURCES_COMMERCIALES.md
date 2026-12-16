# Sources commerciales

Le parcours **Sourcing → Recherche manuelle** permet d’ouvrir les sites dans le navigateur et d’enregistrer le lien précis d’une offre comme piste. Un fabricant, un exposant ou une fiche produit sert de piste jusqu’à vérification du vendeur, de ses coordonnées, des produits et des conditions commerciales.

| Source | Usage | Vérification et collecte |
| --- | --- | --- |
| [Destockplus · Cosmétique et beauté](https://www.destockplus.com/acheter/Cosmetique-Beaute-1-10.html) | Lots, surplus et déstockeurs français. Chercher Nuxe puis les marques prioritaires. | Accueil HTTP 200. Consultation manuelle. Pour automatiser, demander un flux et une autorisation explicite. [Mentions légales](https://www.destockplus.com/legal.php) |
| [Ankorstore](https://www.ankorstore.com/) | Distributeurs et marques B2B. | Accueil HTTP 200. Rechercher manuellement avec le compte acheteur si nécessaire et respecter les conditions d’usage. Les conditions acheteurs interdisent les outils de collecte et d’extraction de données de la plateforme. [Conditions acheteurs](https://support.ankorstore.com/articles/7911860874-terms-of-use-retailers-buyers?lang=en) |
| [Cosmetic Valley](https://www.cosmetic-valley.com/) | Fabricants et acteurs de la distribution en France. | HTTP 403 depuis cet environnement. Consultation humaine selon l’accès du site. Demander un export ou une autorisation avant intégration. |
| [EquipHotel](https://www.equiphotel.com/) | Exposants hôtellerie, spas et produits d’accueil. | HTTP 403 depuis cet environnement. Utiliser l’annuaire officiel manuellement ou demander un export à l’organisateur. |
| [Cosmoprof](https://www.cosmoprof.com/en/visit/exhibitors-directory/) | Fabricants et distributeurs européens. | HTTP 403 depuis cet environnement. Utiliser l’annuaire en consultation humaine selon ses conditions. |
| [Interencheres](https://www.interencheres.com/) | Ventes de liquidations et lots professionnels. | HTTP 403 depuis cet environnement. Consulter et valider chaque vente manuellement. |
| [Nuxe](https://fr.nuxe.com/) | Vérifier les gammes, appellations et références. | Accueil HTTP 200. Le site officiel fournit un repère produit. Vérifier chaque relation de distribution avec une preuve distincte. [Mentions légales](https://fr.nuxe.com/pages/mentions-legales) |

Pour un nouveau connecteur, conserver la documentation de licence ou l’autorisation écrite, préciser les URL et champs approuvés, la réutilisation et les limites de cadence, puis configurer le domaine. Les restrictions d’accès, les comptes et les robots.txt sont à respecter. Les vérifications HTTP ci-dessus datent du 16 décembre 2026.

**Qualification des envois automatiques.** Un premier message automatisé exige un score de 35/100 minimum, un statut qualifié ou revu, un site, un pays, une activité identifiée, une raison sociale ou une immatriculation, une preuve de contact professionnel, un motif de prospection, des produits ou conditions documentés et aucun contrôle de conformité au statut « risque ». Les dossiers incomplets restent à instruire et un lot confirmé conserve son propre statut.

**Catalogue et devis.** L’import disponible traite les lignes CSV et XLSX et extrait le texte des huit premières pages des PDF textuels. Les PDF image nécessitent une transcription ou un OCR externe autorisé. Vérifier devises, quantités, dates, TVA, port et conditions avant le calcul des marges. La production possède déjà un téléchargement Gmail limité à 5 Mio, pour PDF, XLSX, CSV, PNG, JPEG, DOCX et TXT, avec vérification du message, du fournisseur, du nom et de la taille. La version unifiée devra préserver ce téléchargement et réutiliser l’analyse d’import en mode simulation.
