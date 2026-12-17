import { useState, useEffect, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import axios from "axios";
import {
  FaPlus,
  FaTrash,
  FaEdit,
  FaLayerGroup,
  FaBoxes,
  FaSlidersH,
  FaTags,
  FaInfoCircle,
  FaChevronRight,
  FaCheckCircle,
  FaTimes,
  FaGlobe,
  FaPercent
} from "react-icons/fa";
import { setAlert } from "@/features/alert.slice";
import Button from "@/components/Button";
import IconButton from "@/components/IconButton";
import PageHeader from "@/components/PageHeader";
import CustomTable from "@/components/CustomTable";
import Dropdown from "@/components/Dropdown";
import DropdownWithSearchInput from "@/components/DropdownWithSearchInput";
import Dialog from "@/components/Dialog";
import Loader from "@/components/Loader";
import ConfirmationPopup from "@/components/ConfirmationPopup";
import CustomInput from "@/components/CustomInput";
import { authHeaderObj } from "@/app/authHeader";
import useSmartAutoRefresh from "../../../../../../hooks/useSmartAutoRefresh";

const API_URL = import.meta.env.VITE_API_URL;
const PREDEFINED_BENEFITS = [
  "Free Delivery",
  "Product Insurance",
  "Cleanup Kit Included",
  "Extended Warranty (1 Year)",
  "Priority Installation",
  "Maintenance Kit Included",
  "24/7 Support Service"
];

export default function ComboKitVariants({ moduleUniqueId = "ADM_COMBO_KIT_VARIANTS" }) {
  const { countryName } = useParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const isIndia = countryName?.toLowerCase() === "india";
  const baseEndpoint = useMemo(() => {
    return `${API_URL}/combo-kit-variants${isIndia ? "/india" : ""}`;
  }, [isIndia]);

  // General State
  const [loading, setLoading] = useState(true);
  const [loadingForm, setLoadingForm] = useState(false);
  const [, setCountries] = useState([]);
  const [selectedCountry, setSelectedCountry] = useState(null);
  const [countryDetails, setCountryDetails] = useState(null);
  const [configs, setConfigs] = useState([]);
  const [comboKits, setComboKits] = useState([]);
  const [loadingComboKits, setLoadingComboKits] = useState(false);
  const [bosGroups, setBosGroups] = useState([]);
  const [clustersList, setClustersList] = useState([]);
  const [warehousesList, setWarehousesList] = useState([]);
  const [enableStoreCompare, setEnableStoreCompare] = useState(true);
  const [enableKnowMyMargin, setEnableKnowMyMargin] = useState(true);
  const [togglingFeature, setTogglingFeature] = useState(false);

  useEffect(() => {
    const shopBase = (import.meta.env.VITE_BACKEND_URL || "http://localhost:5000") + "/api";
    axios.get(`${shopBase}/india/v1/shop/feature-flags`)
      .then((res) => {
        if (res.data?.data && typeof res.data.data.enable_kit_variants_and_compare === "boolean") {
          setEnableStoreCompare(res.data.data.enable_kit_variants_and_compare);
        }
        if (res.data?.data && typeof res.data.data.enable_know_my_margin === "boolean") {
          setEnableKnowMyMargin(res.data.data.enable_know_my_margin);
        }
      })
      .catch(() => {});
  }, []);

  const handleToggleStoreCompare = async (nextVal) => {
    try {
      setTogglingFeature(true);
      const shopBase = (import.meta.env.VITE_BACKEND_URL || "http://localhost:5000") + "/api";
      await axios.post(`${shopBase}/india/v1/shop/feature-flags`, {
        enable_kit_variants_and_compare: nextVal
      });
      setEnableStoreCompare(nextVal);
      dispatch(setAlert({
        type: "success",
        message: nextVal ? "Store Variants & Compare ENABLED across system" : "Store Variants & Compare HIDDEN across system"
      }));
    } catch {
      dispatch(setAlert({ type: "error", message: "Failed to update feature toggle." }));
    } finally {
      setTogglingFeature(false);
    }
  };

  const handleToggleKnowMyMargin = async (nextVal) => {
    try {
      setTogglingFeature(true);
      const shopBase = (import.meta.env.VITE_BACKEND_URL || "http://localhost:5000") + "/api";
      await axios.post(`${shopBase}/india/v1/shop/feature-flags`, {
        enable_know_my_margin: nextVal
      });
      setEnableKnowMyMargin(nextVal);
      dispatch(setAlert({
        type: "success",
        message: nextVal ? "Know My Margin tab ENABLED in EPC Store" : "Know My Margin tab HIDDEN in EPC Store"
      }));
    } catch {
      dispatch(setAlert({ type: "error", message: "Failed to update Know My Margin toggle." }));
    } finally {
      setTogglingFeature(false);
    }
  };

  useSmartAutoRefresh(["variants", "bos", "kits", "feature_flags"], () => {
    if (selectedCountry) fetchConfigs();
  });

  // Filter lists for main table and form
  const [industryTypes, setIndustryTypes] = useState([]);
  const [categories, setCategories] = useState([]);

  // Main Table Filters
  const [tableIndustryType, setTableIndustryType] = useState("");
  const [tableCategory, setTableCategory] = useState("");
  const [tableSubcategory, setTableSubcategory] = useState("");
  const [tableType, setTableType] = useState("");
  const [tableRange, setTableRange] = useState("");

  const allFiltersSelected = useMemo(() => {
    return !!(tableCategory && tableSubcategory && tableType && tableRange);
  }, [tableCategory, tableSubcategory, tableType, tableRange]);

  const [tableSubcategoriesOptions, setTableSubcategoriesOptions] = useState([]);
  const [tableTypesOptions, setTableTypesOptions] = useState([]);
  const [tableRangesOptions, setTableRangesOptions] = useState([]);

  // Drawer / Form State
  const [showDrawer, setShowDrawer] = useState(false);
  const [editingConfig, setEditingConfig] = useState(null);
  const [editingVariant, setEditingVariant] = useState(null);

  // Tag input helper state per variant card
  const [newFeatureText, setNewFeatureText] = useState({});

  const [formData, setFormData] = useState({
    category_id: "",
    subcategory_id: "",
    type_id: "",
    project_range_id: "",
    variants: [
      { name: "", color: "", additional_price: 0, worth_price: 0, additional_features: [] }
    ]
  });

  const [deleteConfirm, setDeleteConfirm] = useState(null);

  // Helper to calculate total Upgrade Price and Retail Worth based on features
  const calculateVariantPrices = (variants) => {
    return variants.map((v) => {
      let additional_price = 0;
      let worth_price = 0;
      (v.additional_features || []).forEach((f) => {
        const price = Number(typeof f === "object" && f !== null ? f.price : 0) || 0;
        worth_price += price;
        const isFree = typeof f === "object" && f !== null ? f.is_free : true;
        if (!isFree) {
          additional_price += price;
        }
      });
      return {
        ...v,
        additional_price,
        worth_price
      };
    });
  };

  const handleBenefitFieldChange = (varIdx, bIdx, field, value) => {
    setFormData((prev) => {
      const copy = [...prev.variants];
      const list = [...(copy[varIdx].additional_features || [])];

      const currentFeature = list[bIdx];
      const featureObj = typeof currentFeature === "object" && currentFeature !== null
        ? { ...currentFeature }
        : { name: String(currentFeature), price: 0, is_free: true };

      featureObj[field] = value;
      list[bIdx] = featureObj;
      copy[varIdx] = { ...copy[varIdx], additional_features: list };
      const updatedVariants = calculateVariantPrices(copy);
      return { ...prev, variants: updatedVariants };
    });
  };

  const fetchComboKits = async (countryId) => {
    if (!countryId) return;
    try {
      setLoadingComboKits(true);
      const isIndia = countryName?.toLowerCase() === "india";
      const url = `${API_URL}/combo-kits${isIndia ? "/india" : ""}/get-kits?unique_id=ADM_COMBO_KITS&req_for=view&country_id=${countryId}&is_custom=false`;
      const res = await axios.get(url, { headers: authHeaderObj() });
      if (res.data?.status === "success") {
        setComboKits(res.data.data || []);
      }
    } catch (err) {
      console.error("Error fetching combo kits:", err);
    } finally {
      setLoadingComboKits(false);
    }
  };

  // Fetch all master metadata, BOS groups, combo kits, and configs in ONE single optimized request
  useEffect(() => {
    const fetchBootstrap = async () => {
      try {
        setLoading(true);
        const res = await axios.get(
          `${baseEndpoint}/bootstrap?unique_id=${moduleUniqueId}&req_for=view${countryName ? `&country_name=${encodeURIComponent(countryName)}` : ""}`,
          { headers: authHeaderObj() }
        );
        const payload = res.data?.data || {};
        const list = payload.countries || [];
        setCountries(list);
        setIndustryTypes(payload.industry_types || []);
        setCategories(payload.categories || []);
        setBosGroups(payload.bos_groups || []);
        setClustersList(payload.clusters || []);
        setWarehousesList(payload.warehouses || []);
        setConfigs(payload.configs || []);
        setComboKits(payload.combo_kits || []);

        if (countryName) {
          const currentC = list.find((c) => c.name.toLowerCase() === countryName.toLowerCase());
          if (currentC) {
            setSelectedCountry(currentC.id || currentC._id);
            setCountryDetails(currentC);
          }
        } else if (list.length > 0) {
          const activeCountryNames = list.map((c) => c.name.toLowerCase());
          const storedCountry = localStorage.getItem("selected_country_admin");
          const defaultCName =
            storedCountry && activeCountryNames.includes(storedCountry.toLowerCase())
              ? storedCountry.toLowerCase()
              : list[0].name.toLowerCase();

          navigate(`/admin-panel/solar-shop/${defaultCName}/combokit-configurations/combo-kit-variants`, { replace: true });
          return;
        }
      } catch (err) {
        console.error("Error loading bootstrap data:", err);
        dispatch(setAlert({ type: "error", message: "Failed to load master metadata." }));
      } finally {
        setLoading(false);
      }
    };

    fetchBootstrap();
  }, [countryName, moduleUniqueId, baseEndpoint]);

  const fetchConfigs = async () => {
    try {
      setLoading(true);
      const url = `${baseEndpoint}/get-configs?unique_id=${moduleUniqueId}&req_for=view&country_id=${selectedCountry}`;
      const res = await axios.get(url, { headers: authHeaderObj() });
      if (res.data?.status === "success") {
        setConfigs(res.data.data || []);
      }
    } catch (err) {
      console.error("Error fetching configs:", err);
      dispatch(setAlert({ type: "error", message: "Failed to fetch configurations." }));
    } finally {
      setLoading(false);
    }
  };

  const handleTableIndustryTypeChange = async (indId) => {
    setTableIndustryType(indId);
    setTableCategory("");
    setTableSubcategory("");
    setTableType("");
    setTableRange("");
    setCategories([]);
    setTableSubcategoriesOptions([]);
    setTableTypesOptions([]);
    setTableRangesOptions([]);

    try {
      const url = `${API_URL}/project-types/get-categories?unique_id=${moduleUniqueId}&req_for=view${indId ? `&industry_type_id=${indId}` : ''}`;
      const res = await axios.get(url, { headers: authHeaderObj() });
      if (res.data?.status === "success") {
        setCategories(res.data.data || []);
      }
    } catch (err) {
      console.error("Error loading categories for industry:", err);
    }
  };

  // Form metadata selectors loader helpers
  const handleTableCategoryChange = async (catId) => {
    setTableCategory(catId);
    setTableSubcategory("");
    setTableType("");
    setTableRange("");
    setTableSubcategoriesOptions([]);
    setTableTypesOptions([]);
    setTableRangesOptions([]);
    if (!catId) return;

    try {
      const res = await axios.get(
        `${API_URL}/project-types/get-subcategories?unique_id=${moduleUniqueId}&req_for=view&category_id=${catId}`,
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        setTableSubcategoriesOptions(res.data.data || []);
      }
    } catch (err) {
      console.error("Error loading table subcategories:", err);
    }
  };

  const handleTableSubcategoryChange = async (subcatId) => {
    setTableSubcategory(subcatId);
    setTableType("");
    setTableRange("");
    setTableTypesOptions([]);
    setTableRangesOptions([]);
    if (!subcatId) return;

    try {
      const res = await axios.get(
        `${API_URL}/project-types/get-subcategory-types?unique_id=${moduleUniqueId}&req_for=view&subcategory_id=${subcatId}`,
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        setTableTypesOptions(res.data.data || []);
      }
    } catch (err) {
      console.error("Error loading table types:", err);
    }
  };

  const handleTableTypeChange = async (typeId) => {
    setTableType(typeId);
    setTableRange("");
    setTableRangesOptions([]);
    if (!typeId) return;

    try {
      const res = await axios.get(
        `${API_URL}/project-types/get-ranges?unique_id=${moduleUniqueId}&req_for=view&subcategory_type_id=${typeId}`,
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        setTableRangesOptions(res.data.data || []);
      }
    } catch (err) {
      console.error("Error loading table ranges:", err);
    }
  };

  // Main table list filters
  const filteredConfigs = useMemo(() => {
    return configs.filter((c) => {
      if (tableCategory && String(c.category_id?._id || c.category_id) !== tableCategory) return false;
      if (tableSubcategory && String(c.subcategory_id?._id || c.subcategory_id) !== tableSubcategory) return false;
      if (tableType && String(c.type_id?._id || c.type_id) !== tableType) return false;
      if (tableRange && String(c.project_range_id?._id || c.project_range_id) !== tableRange) return false;
      return true;
    });
  }, [configs, tableCategory, tableSubcategory, tableType, tableRange]);

  // Open Drawer for Add Config/Variant
  const handleAddClick = () => {
    const existingConfig = filteredConfigs[0];
    setEditingConfig(existingConfig || null);
    setEditingVariant(null);
    setFormData({
      category_id: tableCategory,
      subcategory_id: tableSubcategory,
      type_id: tableType,
      project_range_id: tableRange,
      variants: [
        {
          name: "",
          variant_code: "",
          color: "",
          capacity_kw: "",
          warranty: "",
          bos_group_id: "",
          cluster_ids: [],
          warehouse_ids: [],
          is_active: true,
          additional_price: 0,
          worth_price: 0,
          additional_features: [],
          combo_kit_id: ""
        }
      ]
    });
    setNewFeatureText({});
    setShowDrawer(true);
  };

  // Open Drawer for Edit specific Variant
  const handleEditVariantClick = (config, variant) => {
    setEditingConfig(config);
    setEditingVariant(variant);
    setFormData({
      category_id: config.category_id?._id || config.category_id,
      subcategory_id: config.subcategory_id?._id || config.subcategory_id,
      type_id: config.type_id?._id || config.type_id,
      project_range_id: config.project_range_id?._id || config.project_range_id,
      variants: [
        {
          id: variant.id || variant._id,
          name: variant.name,
          variant_code: variant.variant_code || "",
          color: variant.color || "",
          capacity_kw: variant.capacity_kw ?? "",
          warranty: variant.warranty || "",
          bos_group_id: variant.bos_group_id?._id || variant.bos_group_id || "",
          cluster_ids: Array.isArray(variant.cluster_ids) ? variant.cluster_ids.map(c => String(c._id || c)) : [],
          warehouse_ids: Array.isArray(variant.warehouse_ids) ? variant.warehouse_ids.map(w => String(w._id || w)) : [],
          is_active: variant.is_active !== false,
          additional_price: variant.additional_price,
          worth_price: variant.worth_price,
          combo_kit_id: variant.combo_kit_id?._id || variant.combo_kit_id || "",
          additional_features: (variant.additional_features || []).map((f) => {
            if (typeof f === "object" && f !== null) {
              return {
                name: f.name || "",
                description: f.description || "",
                price: f.price || 0,
                is_free: !!f.is_free
              };
            }
            return {
              name: String(f),
              description: "",
              price: 0,
              is_free: true
            };
          })
        }
      ]
    });
    setNewFeatureText({});
    setShowDrawer(true);
  };

  // Delete specific Variant
  const handleDeleteVariantClick = async (config, variant) => {
    if (config.variants.length <= 1) {
      handleDeleteClick(config);
      return;
    }

    if (!window.confirm(`Are you sure you want to delete the "${variant.name}" variant?`)) {
      return;
    }

    try {
      setLoading(true);
      const updatedVariants = config.variants.filter((v) => (v.id || v._id) !== (variant.id || variant._id));
      const payload = {
        id: config._id,
        country_id: selectedCountry,
        category_id: config.category_id?._id || config.category_id,
        subcategory_id: config.subcategory_id?._id || config.subcategory_id,
        type_id: config.type_id?._id || config.type_id,
        project_range_id: config.project_range_id?._id || config.project_range_id,
        variants: updatedVariants
      };

      const url = `${baseEndpoint}/update-config?unique_id=ADM_COMBO_KIT_VARIANTS&req_for=edit`;
      const res = await axios.put(url, payload, { headers: authHeaderObj() });
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: "Variant deleted successfully!" }));
        fetchConfigs();
      } else {
        dispatch(setAlert({ type: "error", message: res.data?.message || "Failed to delete variant." }));
      }
    } catch (err) {
      console.error(err);
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "An error occurred." }));
    } finally {
      setLoading(false);
    }
  };

  // Delete Config Click
  const handleDeleteClick = (config) => {
    setDeleteConfirm(config);
  };

  const confirmDelete = async () => {
    if (!deleteConfirm) return;
    try {
      setLoading(true);
      const res = await axios.post(
        `${baseEndpoint}/delete-config?unique_id=ADM_COMBO_KIT_VARIANTS&req_for=delete`,
        { id: deleteConfirm.id || deleteConfirm._id },
        { headers: authHeaderObj() }
      );
      if (res.data?.status === "success") {
        dispatch(setAlert({ type: "success", message: "Variant Configuration deleted successfully!" }));
        fetchConfigs();
      }
    } catch (err) {
      console.error(err);
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to delete configuration." }));
    } finally {
      setDeleteConfirm(null);
      setLoading(false);
    }
  };

  // Form manipulation helpers
  const handleVariantFieldChange = (index, field, value) => {
    setFormData((prev) => {
      const copy = [...prev.variants];
      copy[index] = { ...copy[index], [field]: value };
      return { ...prev, variants: copy };
    });
  };

  const handleAddBenefit = (varIdx, text) => {
    const val = (text || "").trim();
    if (!val) return;
    setFormData((prev) => {
      const copy = [...prev.variants];
      const list = [...(copy[varIdx].additional_features || [])];
      const exists = list.some((f) => {
        const name = typeof f === "object" && f !== null ? f.name : String(f);
        return name.toLowerCase() === val.toLowerCase();
      });
      if (!exists) {
        list.push({
          name: val,
          description: "",
          price: 0,
          is_free: val.toLowerCase().includes("free")
        });
      }
      copy[varIdx] = { ...copy[varIdx], additional_features: list };
      const updatedVariants = calculateVariantPrices(copy);
      return { ...prev, variants: updatedVariants };
    });
    setNewFeatureText((prev) => ({ ...prev, [varIdx]: "" }));
  };

  const handleRemoveBenefit = (varIdx, bIdx) => {
    setFormData((prev) => {
      const copy = [...prev.variants];
      const list = [...(copy[varIdx].additional_features || [])];
      list.splice(bIdx, 1);
      copy[varIdx] = { ...copy[varIdx], additional_features: list };
      const updatedVariants = calculateVariantPrices(copy);
      return { ...prev, variants: updatedVariants };
    });
  };

  // Save/Submit configuration to API
  const handleSaveConfig = async (e) => {
    e.preventDefault();
    const { category_id, subcategory_id, type_id, project_range_id, variants } = formData;
    const singleVariant = variants[0];

    if (!category_id || !subcategory_id || !type_id || !project_range_id) {
      dispatch(setAlert({ type: "error", message: "Please select all mapping filters." }));
      return;
    }

    if (!singleVariant.name?.trim()) {
      dispatch(setAlert({ type: "error", message: "Please enter a variant name." }));
      return;
    }

    if (singleVariant.additional_price === "" || isNaN(Number(singleVariant.additional_price))) {
      dispatch(setAlert({ type: "error", message: "Please configure a valid Upgrade Price." }));
      return;
    }

    if (singleVariant.worth_price === "" || isNaN(Number(singleVariant.worth_price))) {
      dispatch(setAlert({ type: "error", message: "Please configure a valid Retail Worth." }));
      return;
    }

    if (Number(singleVariant.additional_price) > Number(singleVariant.worth_price)) {
      dispatch(setAlert({
        type: "error",
        message: `Upgrade Price (${singleVariant.additional_price}) cannot be greater than Retail Worth (${singleVariant.worth_price}).`
      }));
      return;
    }

    try {
      setLoadingForm(true);

      let payload;
      let url;

      if (editingVariant) {
        // Editing a specific variant: update its entry in the variants array
        const updatedVariants = editingConfig.variants.map((v) => {
          const matches = (v.id || v._id) === (editingVariant.id || editingVariant._id);
          return matches ? singleVariant : v;
        });

        payload = {
          id: editingConfig.id || editingConfig._id,
          country_id: selectedCountry,
          category_id,
          subcategory_id,
          type_id,
          project_range_id,
          variants: updatedVariants
        };
        url = `${baseEndpoint}/update-config?unique_id=ADM_COMBO_KIT_VARIANTS&req_for=edit`;
      } else if (editingConfig) {
        // Adding a new variant to an existing configuration
        const updatedVariants = [...editingConfig.variants, singleVariant];

        payload = {
          id: editingConfig.id || editingConfig._id,
          country_id: selectedCountry,
          category_id,
          subcategory_id,
          type_id,
          project_range_id,
          variants: updatedVariants
        };
        url = `${baseEndpoint}/update-config?unique_id=ADM_COMBO_KIT_VARIANTS&req_for=edit`;
      } else {
        // Creating a new configuration document with this first variant
        payload = {
          country_id: selectedCountry,
          category_id,
          subcategory_id,
          type_id,
          project_range_id,
          variants: [singleVariant]
        };
        url = `${baseEndpoint}/create-config?unique_id=ADM_COMBO_KIT_VARIANTS&req_for=add`;
      }

      const isEdit = !!(editingVariant || editingConfig);
      const res = await (isEdit
        ? axios.put(url, payload, { headers: authHeaderObj() })
        : axios.post(url, payload, { headers: authHeaderObj() }));

      if (res.data?.status === "success") {
        dispatch(
          setAlert({
            type: "success",
            message: editingVariant
              ? "Variant updated successfully!"
              : "Variant added successfully!"
          })
        );
        setShowDrawer(false);
        fetchConfigs();
      } else {
        dispatch(setAlert({ type: "error", message: res.data?.message || "Failed to save variant." }));
      }
    } catch (err) {
      console.error(err);
      dispatch(setAlert({ type: "error", message: err.response?.data?.message || "Failed to save variant." }));
    } finally {
      setLoadingForm(false);
    }
  };

  const tableData = useMemo(() => {
    const list = [];
    filteredConfigs.forEach((config) => {
      (config.variants || []).forEach((variant) => {
        list.push({
          ...variant,
          parentConfig: config
        });
      });
    });
    return list;
  }, [filteredConfigs]);

  const filteredComboKits = useMemo(() => {
    return comboKits.filter((kit) => {
      const kitCat = kit.solar_kit_id?.category_id?._id || kit.solar_kit_id?.category_id;
      const kitSub = kit.solar_kit_id?.subcategory_id?._id || kit.solar_kit_id?.subcategory_id;
      const kitType = kit.solar_kit_id?.type_id?._id || kit.solar_kit_id?.type_id;
      const kitRange = kit.project_range_id?._id || kit.project_range_id;

      return (
        String(kitCat || "") === String(formData.category_id || "") &&
        String(kitSub || "") === String(formData.subcategory_id || "") &&
        String(kitType || "") === String(formData.type_id || "") &&
        String(kitRange || "") === String(formData.project_range_id || "")
      );
    });
  }, [comboKits, formData.category_id, formData.subcategory_id, formData.type_id, formData.project_range_id]);

  const comboKitOptions = useMemo(() => {
    const options = filteredComboKits.map((kit) => ({
      value: String(kit._id || kit.id),
      text: `${kit.name} (Worth: ${countryDetails?.currency_symbol || "₹"}${kit.selling_price_cached || 0})`
    }));

    // If there is an existing selected kit that is not in the filtered list, append it
    formData.variants.forEach((v) => {
      if (v.combo_kit_id) {
        const alreadyExists = options.some(opt => String(opt.value) === String(v.combo_kit_id));
        if (!alreadyExists) {
          const originalKit = comboKits.find(kit => String(kit._id || kit.id) === String(v.combo_kit_id));
          if (originalKit) {
            options.push({
              value: String(originalKit._id || originalKit.id),
              text: `${originalKit.name} (Worth: ${countryDetails?.currency_symbol || "₹"}${originalKit.selling_price_cached || 0})`
            });
          }
        }
      }
    });

    return options;
  }, [filteredComboKits, comboKits, formData.variants, countryDetails]);

  const tableHeaders = [
    { key: "name", label: "Variant", align: "left" },
    { key: "additional_price", label: "Upgrade Price", align: "left" },
    { key: "worth_price", label: "Retail Worth", align: "left" },
    { key: "benefits", label: "Included Benefits", align: "left" },
    { key: "actions", label: "Actions", align: "right" }
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Combo Kit Variants"
        subtitle="Configure product variants with markup pricing and included benefits for different project configurations."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white/10 border border-white/20 text-xs font-bold text-white cursor-pointer">
              <input
                type="checkbox"
                checked={enableStoreCompare}
                disabled={togglingFeature}
                onChange={(e) => handleToggleStoreCompare(e.target.checked)}
                className="w-4 h-4 accent-amber-400"
              />
              <span>Show Variants & Compare in Store</span>
            </label>
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white/10 border border-white/20 text-xs font-bold text-white cursor-pointer">
              <input
                type="checkbox"
                checked={enableKnowMyMargin}
                disabled={togglingFeature}
                onChange={(e) => handleToggleKnowMyMargin(e.target.checked)}
                className="w-4 h-4 accent-emerald-400"
              />
              <span>Show Know My Margin in Store</span>
            </label>
            {allFiltersSelected && (
              <Button onClick={handleAddClick} leftIcon={<FaPlus />}>
                Add Variant
              </Button>
            )}
          </div>
        }
      />

      {loading ? (
        <Loader text="Loading combo kit variants..." />
      ) : (
        <>
          {/* Main Top Filter Cards */}
          <div className="bg-surface rounded-2xl border-2 border-border p-6 shadow-sm flex flex-wrap md:flex-nowrap items-end gap-4">
            <div className="flex-1 min-w-[200px]">
              <Dropdown
                label="Industry Type"
                value={tableIndustryType}
                onChange={handleTableIndustryTypeChange}
                placeholder="All Industry Types"
                options={industryTypes.map((i) => ({ value: String(i.id || i._id), text: i.name }))}
              />
            </div>
            <div className="flex-1 min-w-[200px]">
              <Dropdown
                label="Category"
                value={tableCategory}
                onChange={handleTableCategoryChange}
                placeholder="All Categories"
                options={categories.map((c) => ({ value: String(c.id || c._id), text: c.name }))}
              />
            </div>
            <div className="flex-1 min-w-[200px]">
              <Dropdown
                label="Subcategory"
                value={tableSubcategory}
                onChange={handleTableSubcategoryChange}
                placeholder={tableCategory ? "All Subcategories" : "Select category first..."}
                options={tableSubcategoriesOptions.map((s) => ({ value: String(s.id || s._id), text: s.name }))}
                disabled={!tableCategory}
              />
            </div>
            <div className="flex-1 min-w-[200px]">
              <Dropdown
                label="Project Type"
                value={tableType}
                onChange={handleTableTypeChange}
                placeholder={tableSubcategory ? "All Types" : "Select subcategory first..."}
                options={tableTypesOptions.map((t) => ({ value: String(t.subcategory_type_id || t.id || t._id), text: t.name }))}
                disabled={!tableSubcategory}
              />
            </div>
            <div className="flex-1 min-w-[200px]">
              <Dropdown
                label="Range"
                value={tableRange}
                onChange={setTableRange}
                placeholder={tableType ? "All Ranges" : "Select project type first..."}
                options={tableRangesOptions.map((r) => ({
                  value: String(r.id || r._id),
                  text: `${r.min_value} - ${r.max_value} ${r.unit_symbol || "kW"}`
                }))}
                disabled={!tableType}
              />
            </div>
            {(tableIndustryType || tableCategory || tableSubcategory || tableType || tableRange) && (
              <Button
                variant="secondary"
                onClick={() => {
                  setTableIndustryType("");
                  setTableCategory("");
                  setTableSubcategory("");
                  setTableType("");
                  setTableRange("");
                  setTableSubcategoriesOptions([]);
                  setTableTypesOptions([]);
                  setTableRangesOptions([]);
                }}
                className="rounded-xl h-[44px]"
              >
                Clear Filters
              </Button>
            )}
          </div>

          {/* Configs Table */}
          <div className="bg-surface rounded-2xl border-2 border-border/60 shadow-sm overflow-hidden flex flex-col min-h-[400px]">
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-surface-hover/30 border-b border-border flex flex-wrap items-center justify-between gap-2.5">
              <h2 className="text-xs font-black text-text-primary flex items-center gap-2.5 sm:gap-3 uppercase tracking-wider sm:tracking-[0.2em]">
                <div className="p-2 sm:p-2.5 bg-primary/10 rounded-xl text-primary border border-primary/10 shadow-inner shrink-0">
                  <FaLayerGroup size={14} />
                </div>
                Configured Upgrade Variants
              </h2>
              <span className="text-[10px] font-black text-text-muted uppercase tracking-wider sm:tracking-widest bg-surface-hover px-3 py-1.5 rounded-lg border border-border/40 whitespace-nowrap">
                {filteredConfigs.length} Kit Group{filteredConfigs.length === 1 ? "" : "s"} • {tableData.length} Variants
              </span>
            </div>

            <div className="flex-1 p-6">
              {loading ? (
                <div className="py-16 flex justify-center">
                  <Loader text="Loading variants..." />
                </div>
              ) : filteredConfigs.length === 0 ? (
                <div className="flex flex-col items-center justify-center p-8 bg-surface-hover/10 border-2 border-dashed border-border rounded-2xl min-h-[300px] text-center space-y-4">
                  <div className="p-4 bg-primary/5 text-primary rounded-full border border-primary/10">
                    <FaBoxes size={32} />
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-black text-sm text-text-primary uppercase tracking-wider">
                      No Variants Configured
                    </h3>
                    <p className="text-xs text-text-muted max-w-sm">
                      {allFiltersSelected
                        ? "There are no upgrade variants configured for this selected category, subcategory, project type, and capacity range combination."
                        : "Select Category, Subcategory, Project Type, and Range above to add variants."}
                    </p>
                  </div>
                  {allFiltersSelected && (
                    <Button onClick={handleAddClick} leftIcon={<FaPlus />}>
                      Configure Variants for this Selection
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-5">
                  {filteredConfigs.map((cfg) => {
                    const cfgId = cfg.id || cfg._id;
                    const rangeLabel = cfg.project_range_id
                      ? `${cfg.project_range_id.min_value} - ${cfg.project_range_id.max_value} ${cfg.project_range_id.unit_id?.symbol || "kW"}`
                      : null;
                    const projectTypeName = cfg.type_id?.type?.name || null;
                    const linkedKitNames = Array.from(
                      new Set(
                        (cfg.variants || [])
                          .map((v) => v.combo_kit_id?.name)
                          .filter(Boolean)
                      )
                    );
                    const cardTitle =
                      linkedKitNames.length > 0
                        ? linkedKitNames.join(" / ")
                        : `${cfg.category_id?.name || "Solar Kit"} (${rangeLabel || "All Ranges"})`;

                    return (
                      <div
                        key={cfgId}
                        className="rounded-2xl border-2 border-border bg-surface overflow-hidden shadow-xs"
                      >
                        {/* Outer Kit Group Header */}
                        <div className="px-5 py-3.5 bg-surface-hover/50 border-b border-border flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2.5 flex-wrap">
                              <span className="font-black text-sm text-text-primary">
                                {cardTitle}
                              </span>
                              <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                                {(cfg.variants || []).length} Variant{(cfg.variants || []).length === 1 ? "" : "s"}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-text-secondary font-semibold">
                              {cfg.category_id?.name && <span>{cfg.category_id.name}</span>}
                              {cfg.subcategory_id?.name && <span>• {cfg.subcategory_id.name}</span>}
                              {projectTypeName && <span>• {projectTypeName}</span>}
                              {rangeLabel && (
                                <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-400 font-bold">
                                  Range: {rangeLabel}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Inner Variants List */}
                        <div className="divide-y divide-border">
                          {(cfg.variants || []).map((item) => {
                            const vid = item.id || item._id;
                            const mappedBos = item.bos_group_id
                              ? bosGroups.find((b) => String(b._id || b.id) === String(item.bos_group_id))
                              : null;

                            return (
                              <div
                                key={vid}
                                className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-surface-hover/20 transition-colors"
                              >
                                <div className="space-y-1.5 min-w-[220px]">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span
                                      className="w-3 h-3 rounded-full border border-border shrink-0"
                                      style={{ backgroundColor: item.color || "#2f4cbd" }}
                                    />
                                    <span className="font-black text-text-primary text-sm">
                                      {item.name}
                                    </span>
                                    {item.capacity_kw != null && (
                                      <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-primary/10 text-primary">
                                        {item.capacity_kw} kW
                                      </span>
                                    )}
                                    {item.variant_code && (
                                      <span className="text-[10px] font-mono text-text-muted bg-surface-hover px-1.5 py-0.5 rounded">
                                        {item.variant_code}
                                      </span>
                                    )}
                                    <span
                                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                        item.is_active === false
                                          ? "bg-red-100 text-red-700"
                                          : "bg-emerald-100 text-emerald-700"
                                      }`}
                                    >
                                      {item.is_active === false ? "Inactive" : "Active"}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-text-secondary">
                                    <span>
                                      <strong>BOS:</strong> {mappedBos ? mappedBos.name : "Default Kit BOS"}
                                    </span>
                                    {item.warranty && (
                                      <span>• <strong>Warranty:</strong> {item.warranty}</span>
                                    )}
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-6">
                                  <div>
                                    <p className="text-[10px] uppercase font-bold text-text-muted">Upgrade Price</p>
                                    <p className="font-black text-sm text-text-primary">
                                      {countryDetails?.currency_symbol || "₹"}{item.additional_price}
                                    </p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] uppercase font-bold text-text-muted">Retail Worth</p>
                                    <p className="font-bold text-sm text-text-secondary">
                                      {countryDetails?.currency_symbol || "₹"}{item.worth_price}
                                    </p>
                                  </div>
                                  <div className="min-w-[160px] max-w-[260px]">
                                    <p className="text-[10px] uppercase font-bold text-text-muted mb-1">Included Benefits</p>
                                    {item.additional_features?.length > 0 ? (
                                      <div className="flex flex-wrap gap-1">
                                        {item.additional_features.map((feature, fIdx) => {
                                          const isObj = typeof feature === "object" && feature !== null;
                                          const name = isObj ? feature.name : String(feature);
                                          const price = isObj ? feature.price : 0;
                                          const isFree = isObj ? feature.is_free : true;
                                          return (
                                            <span
                                              key={fIdx}
                                              className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                                                isFree ? "bg-success/10 text-success" : "bg-primary/10 text-primary"
                                              }`}
                                            >
                                              {name} ({isFree ? "Free" : `${countryDetails?.currency_symbol || "₹"}${price}`})
                                            </span>
                                          );
                                        })}
                                      </div>
                                    ) : (
                                      <span className="text-[11px] text-text-muted italic">No benefits</span>
                                    )}
                                  </div>
                                </div>

                                <div className="flex items-center justify-end gap-1.5 shrink-0">
                                  <IconButton
                                    tooltip="Edit Variant"
                                    onClick={() => handleEditVariantClick(cfg, item)}
                                  >
                                    <FaEdit size={14} />
                                  </IconButton>
                                  <IconButton
                                    tooltip="Delete Variant"
                                    onClick={() => handleDeleteVariantClick(cfg, item)}
                                    variant="danger"
                                  >
                                    <FaTrash size={14} />
                                  </IconButton>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* Configuration Dialog */}
      <Dialog
        isOpen={showDrawer}
        onClose={() => setShowDrawer(false)}
        title={editingConfig ? "Edit Variant Setup" : "Configure Upgrade Variants"}
        size="lg"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowDrawer(false)}
              className="rounded-xl font-bold uppercase tracking-wider text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleSaveConfig}
              loading={loadingForm}
              className="rounded-xl font-bold uppercase tracking-wider text-xs"
            >
              Save Configuration
            </Button>
          </>
        }
      >
        {/* Subtitle */}
        <p className="text-xs text-text-muted mb-6 -mt-2">
          Set variants and matching upgrade prices for a specific product context.
        </p>

        <form onSubmit={handleSaveConfig} className="space-y-6">
          {/* Context defined automatically by active selection */}

          {/* Variants Configuration Section */}
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <h4 className="text-xs font-black text-text-primary tracking-wider uppercase flex items-center gap-2">
                <FaBoxes className="text-primary" />
                Configure Variant Card
              </h4>
            </div>

            <div className="grid grid-cols-1 gap-6">
              {formData.variants.map((v, varIdx) => (
                <div
                  key={varIdx}
                  className="bg-surface rounded-2xl border-2 border-border p-5 relative shadow-sm space-y-4 transition-all hover:border-primary/40"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-border">
                    <div className="flex items-center gap-2 flex-1">
                      <span className="text-xs font-black text-primary uppercase bg-primary/5 px-2.5 py-1 rounded-lg border border-primary/10">
                        Variant #{varIdx + 1}
                      </span>
                      <input
                        type="text"
                        value={v.name}
                        onChange={(e) => handleVariantFieldChange(varIdx, "name", e.target.value)}
                        placeholder="e.g. Standard, Premium, Elite"
                        className="font-black text-sm bg-transparent outline-none border-b border-transparent focus:border-primary text-text-primary px-1 flex-1 min-w-[120px]"
                      />
                    </div>
                    <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                      <span className="text-[10px] font-bold text-text-secondary uppercase tracking-wider">
                        Color Theme:
                      </span>
                      <input
                        type="color"
                        value={v.color || "#2f4cbd"}
                        onChange={(e) => handleVariantFieldChange(varIdx, "color", e.target.value)}
                        className="w-7 h-7 rounded-lg border border-border cursor-pointer bg-transparent"
                      />
                      <input
                        type="text"
                        placeholder="#2f4cbd"
                        value={v.color || ""}
                        onChange={(e) => handleVariantFieldChange(varIdx, "color", e.target.value)}
                        className="w-20 text-xs bg-surface-hover hover:bg-surface-hover/80 text-text-secondary outline-none border border-border rounded-lg px-2 py-1"
                      />
                    </div>
                  </div>

                    {/* Main Combo Kit Selector */}
                    <div className="bg-surface-hover/40 p-3 rounded-xl border border-border">
                      <label className="text-xs font-bold text-text-secondary block mb-1.5">
                        Main Combo Kit (Kis Kit Ka Variant Hai?)
                      </label>
                      <select
                        value={v.combo_kit_id || ""}
                        onChange={(e) => handleVariantFieldChange(varIdx, "combo_kit_id", e.target.value)}
                        className="w-full p-2.5 rounded-xl border border-border bg-surface text-xs font-semibold text-text-primary outline-none"
                      >
                        <option value="">-- Apply to all kits in this Category / Range --</option>
                        {(filteredComboKits.length > 0 ? filteredComboKits : comboKits).map((ck) => (
                          <option key={ck._id || ck.id} value={ck._id || ck.id}>
                            {ck.name} {ck.selling_price_cached ? `(₹${Number(ck.selling_price_cached).toLocaleString("en-IN")})` : ""}
                          </option>
                        ))}
                      </select>
                      <p className="text-[10px] text-text-muted mt-1">
                        Specific kit select karein ya blank chhodein agar is Category + Range ke sabhi kits par apply karna hai.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Additional Price */}
                    <div>
                      <CustomInput
                        label={`Upgrade Price (${countryDetails?.currency_symbol || "₹"}) - Calculated`}
                        type="number"
                        value={v.additional_price}
                        disabled
                        placeholder="Calculated automatically"
                        inputClassName="font-bold"
                      />
                    </div>

                    {/* Worth Price */}
                    <div>
                      <CustomInput
                        label={`Retail Worth (${countryDetails?.currency_symbol || "₹"}) - Calculated`}
                        type="number"
                        value={v.worth_price}
                        disabled
                        placeholder="Calculated automatically"
                        inputClassName="font-bold"
                      />
                    </div>
                  </div>

                  {/* Variant Specs, BOS Kit Group & Activation */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-border/60">
                    <CustomInput
                      label="Variant Code (Optional)"
                      type="text"
                      value={v.variant_code || ""}
                      onChange={(e) => handleVariantFieldChange(varIdx, "variant_code", e.target.value)}
                      placeholder="e.g., 3KW-PRO-BOS"
                    />
                    <CustomInput
                      label="Capacity (kW)"
                      type="number"
                      value={v.capacity_kw ?? ""}
                      onChange={(e) => handleVariantFieldChange(varIdx, "capacity_kw", e.target.value)}
                      placeholder="e.g., 3"
                    />
                    <CustomInput
                      label="Warranty Details"
                      type="text"
                      value={v.warranty || ""}
                      onChange={(e) => handleVariantFieldChange(varIdx, "warranty", e.target.value)}
                      placeholder="e.g., 25 Yrs Panel / 5 Yrs Inverter"
                    />
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-bold text-text-secondary">
                          Mapped BOS Kit Group
                        </label>
                        <button
                          type="button"
                          onClick={() => navigate(`/admin-panel/solar-shop/${countryName || "india"}/combokit-configurations/bos-kits`)}
                          className="text-[11px] font-bold text-primary hover:underline cursor-pointer"
                        >
                          + Create / Manage BOS Groups
                        </button>
                      </div>
                      <select
                        value={v.bos_group_id || ""}
                        onChange={(e) => handleVariantFieldChange(varIdx, "bos_group_id", e.target.value)}
                        className="w-full p-2.5 rounded-xl border border-border bg-surface text-xs font-semibold text-text-primary outline-none"
                      >
                        <option value="">-- Use Default Kit BOS --</option>
                        {bosGroups.map((bg) => (
                          <option key={bg._id || bg.id} value={bg._id || bg.id}>
                            {bg.name} ({(bg.items?.length || bg.components?.length || 0)} items)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-border/50">
                      <div>
                        <label className="text-xs font-bold text-text-secondary block mb-1.5">
                          1. Allowed Warehouses (Select warehouse to auto-pick its clusters)
                        </label>
                        <div className="max-h-36 overflow-y-auto p-2.5 rounded-xl border border-border bg-surface space-y-1.5">
                          {warehousesList.length === 0 ? (
                            <span className="text-[11px] text-text-muted">No active warehouses found</span>
                          ) : (
                            warehousesList.map((wh) => {
                              const wid = String(wh._id || wh.id);
                              const checked = (v.warehouse_ids || []).includes(wid);
                              const mappedClusters = wh.mapped_cluster_ids || [];
                              return (
                                <label key={wid} className="flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-surface-hover/50 p-1 rounded-lg">
                                  <span className="flex items-center gap-2 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) => {
                                        const isChecked = e.target.checked;
                                        const prevWhIds = v.warehouse_ids || [];
                                        const nextWhIds = isChecked
                                          ? [...prevWhIds, wid]
                                          : prevWhIds.filter((id) => id !== wid);

                                        // Auto-select mapped clusters when checking a warehouse; clean up exclusive clusters on uncheck
                                        const prevClusterIds = v.cluster_ids || [];
                                        let nextClusterIds;
                                        if (isChecked) {
                                          nextClusterIds = Array.from(new Set([...prevClusterIds, ...mappedClusters]));
                                        } else {
                                          const stillMapped = new Set();
                                          warehousesList
                                            .filter((w) => nextWhIds.includes(String(w._id || w.id)))
                                            .forEach((w) => (w.mapped_cluster_ids || []).forEach((cid) => stillMapped.add(cid)));
                                          const removedSet = new Set(mappedClusters.filter((cid) => !stillMapped.has(cid)));
                                          nextClusterIds = prevClusterIds.filter((cid) => !removedSet.has(cid));
                                        }

                                        setFormData((prev) => {
                                          const nextVariants = [...prev.variants];
                                          nextVariants[varIdx] = {
                                            ...nextVariants[varIdx],
                                            warehouse_ids: nextWhIds,
                                            cluster_ids: nextClusterIds,
                                          };
                                          return { ...prev, variants: nextVariants };
                                        });
                                      }}
                                      className="accent-primary shrink-0"
                                    />
                                    <span className="truncate font-medium">{wh.warehouse_name || wh.name} ({wh.warehouse_code})</span>
                                  </span>
                                  {mappedClusters.length > 0 && (
                                    <span className="text-[10px] font-bold text-primary bg-primary/10 px-1.5 py-0.5 rounded shrink-0">
                                      {mappedClusters.length} clusters
                                    </span>
                                  )}
                                </label>
                              );
                            })
                          )}
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-xs font-bold text-text-secondary">
                            2. Allowed Clusters ({(v.cluster_ids || []).length} selected)
                          </label>
                          {(v.cluster_ids || []).length > 0 && (
                            <button
                              type="button"
                              onClick={() => handleVariantFieldChange(varIdx, "cluster_ids", [])}
                              className="text-[10px] font-bold text-danger hover:underline cursor-pointer"
                            >
                              Clear All
                            </button>
                          )}
                        </div>
                        <div className="max-h-36 overflow-y-auto p-2.5 rounded-xl border border-border bg-surface space-y-1">
                          {clustersList.length === 0 ? (
                            <span className="text-[11px] text-text-muted">No active clusters found</span>
                          ) : (
                            [...clustersList]
                              .sort((a, b) => {
                                const aSel = (v.cluster_ids || []).includes(String(a._id || a.id)) ? 0 : 1;
                                const bSel = (v.cluster_ids || []).includes(String(b._id || b.id)) ? 0 : 1;
                                return aSel - bSel;
                              })
                              .map((cl) => {
                                const cid = String(cl._id || cl.id);
                                const checked = (v.cluster_ids || []).includes(cid);
                                return (
                                  <label key={cid} className={`flex items-center gap-2 text-xs cursor-pointer p-1 rounded-lg ${checked ? "bg-primary/5 font-semibold text-primary" : "hover:bg-surface-hover/40"}`}>
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) => {
                                        const prevIds = v.cluster_ids || [];
                                        const nextIds = e.target.checked
                                          ? [...prevIds, cid]
                                          : prevIds.filter((id) => id !== cid);
                                        handleVariantFieldChange(varIdx, "cluster_ids", nextIds);
                                      }}
                                      className="accent-primary shrink-0"
                                    />
                                    <span className="truncate">{cl.cluster_name} ({cl.cluster_code}){cl.state_name ? ` — ${cl.state_name}` : ""}</span>
                                  </label>
                                );
                              })
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="md:col-span-2 flex items-center justify-between p-3 rounded-xl bg-surface-hover/40 border border-border">
                      <div>
                        <p className="text-xs font-bold text-text-primary">Variant Status</p>
                        <p className="text-[11px] text-text-secondary">Only active variants appear in Storefront & Comparison</p>
                      </div>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={v.is_active !== false}
                          onChange={(e) => handleVariantFieldChange(varIdx, "is_active", e.target.checked)}
                          className="w-4 h-4 accent-primary"
                        />
                        <span className="text-xs font-bold text-text-primary">
                          {v.is_active !== false ? "Active" : "Inactive"}
                        </span>
                      </label>
                    </div>
                  </div>

                  {/* Benefits / Offers Configurator */}
                  <div className="space-y-3">
                    <label className="text-xs font-bold text-text-secondary flex items-center gap-1.5">
                      <FaTags className="text-primary/60" />
                      Included Benefits &amp; Offers (Configure price &amp; is free)
                    </label>

                    {/* Structured Benefits List */}
                    <div className="space-y-2">
                      {(v.additional_features || []).map((feature, fIdx) => {
                        const isObj = typeof feature === "object" && feature !== null;
                        const featureName = isObj ? feature.name : String(feature);
                        const featurePrice = isObj ? feature.price : 0;
                        const featureIsFree = isObj ? feature.is_free : true;
                        const featureDescription = isObj ? feature.description : "";

                        return (
                          <div
                            key={fIdx}
                            className="flex flex-col gap-2 bg-surface-hover/30 p-3 rounded-xl border border-border transition-all hover:bg-surface-hover/50"
                          >
                            <div className="flex flex-wrap md:flex-nowrap items-center gap-3 w-full">
                              <div className="flex-1 min-w-[150px] font-bold text-xs text-text-primary flex items-center gap-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                                {featureName}
                              </div>
                              <div className="w-[120px] flex items-center gap-1.5">
                                <span className="text-[10px] text-text-muted font-bold uppercase shrink-0">
                                  {countryDetails?.currency_symbol || "₹"}
                                </span>
                                <input
                                  type="number"
                                  placeholder="Price"
                                  value={featurePrice === 0 && !featureIsFree ? "" : featurePrice}
                                  onChange={(e) =>
                                    handleBenefitFieldChange(varIdx, fIdx, "price", Number(e.target.value))
                                  }
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-border text-xs focus:border-primary outline-none bg-surface"
                                />
                              </div>
                              <label className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface border border-border cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={featureIsFree}
                                  onChange={(e) =>
                                    handleBenefitFieldChange(varIdx, fIdx, "is_free", e.target.checked)
                                  }
                                  className="rounded text-primary focus:ring-primary h-3.5 w-3.5"
                                />
                                <span className="text-[10px] font-bold text-text-secondary uppercase tracking-wider">
                                  Free
                                </span>
                              </label>
                              <button
                                type="button"
                                onClick={() => handleRemoveBenefit(varIdx, fIdx)}
                                className="p-2 rounded-lg text-text-muted hover:bg-danger/10 hover:text-danger transition-all"
                                title="Remove Benefit"
                              >
                                <FaTrash size={12} />
                              </button>
                            </div>
                            <div className="pl-3.5 w-full">
                              <CustomInput
                                type="textarea"
                                placeholder="Benefit description (optional)..."
                                value={featureDescription || ""}
                                onChange={(e) =>
                                  handleBenefitFieldChange(varIdx, fIdx, "description", e.target.value)
                                }
                                rows={2}
                                inputClassName="!py-2 !px-3 text-xs"
                              />
                            </div>
                          </div>
                        );
                      })}
                      {!(v.additional_features || []).length && (
                        <div className="text-xs text-text-muted italic bg-surface-hover/10 border border-dashed border-border rounded-xl p-4 text-center">
                          No benefits or offers configured for this variant yet.
                        </div>
                      )}
                    </div>

                    {/* Add tag inputs */}
                    <div className="flex items-center gap-2 max-w-md pt-1">
                      <input
                        type="text"
                        value={newFeatureText[varIdx] || ""}
                        onChange={(e) =>
                          setNewFeatureText((prev) => ({ ...prev, [varIdx]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddBenefit(varIdx, newFeatureText[varIdx]);
                          }
                        }}
                        placeholder="Type a custom offer..."
                        className="flex-1 px-3 py-1.5 rounded-xl border-2 border-border outline-none text-xs focus:border-primary transition-all bg-surface"
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => handleAddBenefit(varIdx, newFeatureText[varIdx])}
                        className="rounded-xl py-2 px-3 text-xs"
                      >
                        Add
                      </Button>
                    </div>

                    {/* Predefined benefits quick chips */}
                    <div className="pt-1 space-y-1">
                      <span className="text-[10px] text-text-muted uppercase font-black tracking-wider block">
                        Quick Recommendations:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {PREDEFINED_BENEFITS.filter(
                          (p) =>
                            !(v.additional_features || []).some(
                              (f) =>
                                (typeof f === "object" && f !== null ? f.name : String(f)).toLowerCase() ===
                                p.toLowerCase()
                            )
                        ).map((b) => (
                          <button
                            type="button"
                            key={b}
                            onClick={() => handleAddBenefit(varIdx, b)}
                            className="text-[10px] font-bold text-text-secondary hover:text-primary hover:border-primary/50 hover:bg-primary/5 px-2.5 py-1 rounded-lg border border-border transition-all"
                          >
                            + {b}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </form>
      </Dialog>

      {/* Delete Confirmation Popup */}
      {deleteConfirm && (
        <ConfirmationPopup
          isOpen={true}
          title="Delete Variant Configuration"
          message={`Are you sure you want to delete the variant configuration for category "${deleteConfirm.category_id?.name || "N/A"}"? This action cannot be undone.`}
          onConfirm={confirmDelete}
          onClose={() => setDeleteConfirm(null)}
          onCancel={() => setDeleteConfirm(null)}
        />
      )}
    </div>
  );
}
